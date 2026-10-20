/** Log useful diagnostics without returning SQL, parameters, or stack traces to clients. */
export function journalError(req: any, res: any, error: any) {
  const status = Number(error.statusCode) || 500;
  req.log?.error({
    endpoint: `${req.method} ${req.originalUrl}`,
    journalId: error.journalId ?? res.locals?.journalId ?? req.params.id,
    userId: req.staff?.id,
    requestedStatus: req.body?.status,
    databaseCode: error.code,
    message: error.message,
    stack: error.stack,
    queryLocation: error.queryLocation ?? "finance.journalWorkflow",
    parameterTypes: error.parameterTypes,
  }, "Journal workflow failed");
  res.status(status).json({
    error: status >= 500
      ? "The journal action could not be completed. No success was recorded. Please retry or contact your administrator."
      : error.message,
  });
}
