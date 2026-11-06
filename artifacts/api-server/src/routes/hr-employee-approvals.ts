import { Router } from "express";
import { pool } from "@workspace/db";
import { decideApproval, ensureApprovalLinkSchema, submitForApprovalInTransaction } from "../lib/approval-links";
import { assertHrBranchAccess, hrBranchScope, httpStatus } from "../lib/hr-access";
import { validateEmployeeRecord } from "../lib/employee-validation";

const router = Router();

const currentRecordJson = `jsonb_build_object(
  'empId',e.emp_id,'fullName',e.full_name,'cprNumber',e.cpr_number,
  'passportNumber',e.passport_number,'visaNumber',e.visa_number,'nationality',e.nationality,
  'department',e.department,'branch',e.branch,'manager',e.manager,'jobTitle',e.job_title,
  'dateOfJoining',e.date_of_joining,'status',e.status,'basicSalary',e.basic_salary::numeric,
  'employmentType',e.employment_type,'phone',e.phone,'email',e.email,'hrDetails',e.hr_details
)`;

router.get("/hr/employee-changes", async (req, res) => {
  try {
    const scope = hrBranchScope(req.staff!, typeof req.query.branch === "string" ? req.query.branch : undefined);
    const params: unknown[] = [];
    let where = "";
    if (scope) {
      params.push(scope);
      where = `WHERE r.branch=ANY($1::text[]) AND r.proposed_data->>'branch'=ANY($1::text[])`;
    }
    const { rows } = await pool.query(
      `SELECT r.*,e.emp_id,e.full_name,e.branch AS current_branch,
              ${currentRecordJson} AS current_data
       FROM employee_change_requests r
       JOIN employees e ON e.id=r.employee_id
       ${where}
       ORDER BY r.created_at DESC
       LIMIT 300`,
      params,
    );
    res.json(rows.map((row: any) => {
      const canReview = row.status === "Pending" && row.submitted_by_id !== req.staff!.id;
      const canResubmit = ["Returned", "Rejected"].includes(row.status) && row.submitted_by_id === req.staff!.id;
      return {
        id: row.id,
        employeeId: row.employee_id,
        employeeNo: row.emp_id,
        action: row.action,
        branch: row.branch,
        name: row.proposed_data?.fullName ?? row.full_name,
        status: row.status,
        submittedBy: row.submitted_by,
        submittedById: row.submitted_by_id,
        submittedAt: row.created_at,
        decidedBy: row.decided_by,
        comment: row.comment,
        history: row.history ?? [],
        currentData: row.current_data,
        proposedData: row.proposed_data,
        canReview,
        canResubmit,
      };
    }));
  } catch (error) {
    res.status(httpStatus(error)).json({ error: error instanceof Error ? error.message : "Employee approvals could not be loaded." });
  }
});

router.post("/hr/employee-changes/:id/decision", async (req, res) => {
  try {
    if (!req.staff?.id) {
      res.status(401).json({ error: "Sign in before deciding an employee change." });
      return;
    }
    const status = req.body?.status;
    if (status !== "Approved" && status !== "Returned" && status !== "Rejected") {
      res.status(400).json({ error: "Choose Approved, Returned, or Rejected." });
      return;
    }
    const { rows } = await pool.query(
      `SELECT r.*,e.branch AS current_branch
       FROM employee_change_requests r
       JOIN employees e ON e.id=r.employee_id
       WHERE r.id=$1`,
      [req.params.id],
    );
    const request = rows[0];
    if (!request) {
      res.status(404).json({ error: "Employee change request not found." });
      return;
    }
    assertHrBranchAccess(req.staff, request.current_branch);
    assertHrBranchAccess(req.staff, request.proposed_data?.branch);
    if (request.submitted_by_id === req.staff.id) {
      res.status(403).json({ error: "The employee-change submitter cannot approve, return, or reject their own request." });
      return;
    }
    const comment = req.body?.comment == null ? "" : req.body.comment;
    if (typeof comment !== "string" || comment.length > 1000) {
      res.status(400).json({ error: "Comments must be 1000 characters or fewer." });
      return;
    }
    if (status !== "Approved" && !comment.trim()) {
      res.status(400).json({ error: "Add a reason when returning or rejecting an employee change." });
      return;
    }
    const { rows: approvals } = await pool.query(
      `SELECT id FROM approvals WHERE source_type='employee_change' AND source_id=$1`,
      [request.id],
    );
    if (!approvals[0]) {
      res.status(409).json({ error: "This employee change has no linked approval record." });
      return;
    }
    const result = await decideApproval(approvals[0].id, status, comment, {
      id: req.staff.id,
      name: req.staff.name,
    });
    res.json({ id: request.id, status: result.status, decidedBy: result.decided_by, comment: result.comment });
  } catch (error) {
    res.status(httpStatus(error)).json({ error: error instanceof Error ? error.message : "Employee change decision failed." });
  }
});

router.post("/hr/employee-changes/:id/resubmit", async (req, res) => {
  const client = await pool.connect();
  try {
    if (!req.staff?.id) {
      res.status(401).json({ error: "Sign in before resubmitting an employee change." });
      return;
    }
    const parsed = validateEmployeeRecord(req.body?.proposedData);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    await ensureApprovalLinkSchema();
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT r.*,e.emp_id,e.branch AS current_branch
       FROM employee_change_requests r
       JOIN employees e ON e.id=r.employee_id
       WHERE r.id=$1 FOR UPDATE OF r,e`,
      [req.params.id],
    );
    const request = rows[0];
    if (!request) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "Employee change request not found." });
      return;
    }
    if (!["Returned", "Rejected"].includes(request.status)) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Only returned or rejected employee changes can be corrected and resubmitted." });
      return;
    }
    if (request.submitted_by_id !== req.staff.id) {
      await client.query("ROLLBACK");
      res.status(403).json({ error: "Only the original submitter can resubmit this request." });
      return;
    }
    const record = { ...parsed.value, empId: request.emp_id };
    assertHrBranchAccess(req.staff, request.current_branch);
    assertHrBranchAccess(req.staff, record.branch);
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`employee-cpr:${record.cprNumber.toLowerCase()}`]);
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`employee-id:${request.emp_id.toLowerCase()}`]);
    const currentConflict = await client.query(
      `SELECT id FROM employees
       WHERE id<>$3 AND (lower(cpr_number)=lower($1) OR lower(emp_id)=lower($2))
       LIMIT 1`,
      [record.cprNumber, request.emp_id, request.employee_id],
    );
    const pendingConflict = await client.query(
      `SELECT id FROM employee_change_requests
       WHERE id<>$1 AND status IN ('Pending','Returned') AND employee_id<>$2
         AND (lower(proposed_data->>'cprNumber')=lower($3)
           OR lower(proposed_data->>'empId')=lower($4))
       LIMIT 1`,
      [request.id, request.employee_id, record.cprNumber, request.emp_id],
    );
    if (currentConflict.rows.length || pendingConflict.rows.length) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Another employee or pending request already uses this CPR or staff number." });
      return;
    }
    const proposedData = { ...record };
    await client.query(
      `UPDATE employee_change_requests
       SET proposed_data=$1::jsonb, branch=$2, comment='', updated_at=NOW()
       WHERE id=$3`,
      [JSON.stringify(proposedData), request.current_branch, request.id],
    );
    await submitForApprovalInTransaction(client, {
      type: "Employee Change",
      sourceType: "employee_change",
      sourceId: request.id,
      sourceNo: request.emp_id,
      sourcePath: `/hr/employees?review=${encodeURIComponent(request.id)}`,
      submittedById: req.staff.id,
      submittedBy: req.staff.name,
      date: record.dateOfJoining,
      amount: null,
      description: `${request.action === "Create" ? "New employee" : "Changes for"} ${record.fullName} · ${record.branch}`,
    });
    await client.query("COMMIT");
    res.json({ id: request.id, status: "Pending", employeeId: request.employee_id });
  } catch (error) {
    await client.query("ROLLBACK");
    res.status(httpStatus(error)).json({ error: error instanceof Error ? error.message : "Employee change could not be resubmitted." });
  } finally {
    client.release();
  }
});

export default router;
