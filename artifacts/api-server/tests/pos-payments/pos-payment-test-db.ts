export interface TestPaymentMethod {
  id: string;
  name: string;
  type: string;
  enabled: boolean;
}

export const posPaymentTestState = {
  methods: [] as TestPaymentMethod[],
  orders: [] as Record<string, any>[],
  payments: [] as Record<string, any>[],
  financeEvents: [] as Record<string, any>[],
  financeMappings: {} as Record<string, any>,
  accounts: [] as Record<string, any>[],
  journals: [] as Record<string, any>[],
  begins: 0,
  commits: 0,
  rollbacks: 0,
};

export function resetPosPaymentTestState(methods: TestPaymentMethod[]) {
  posPaymentTestState.methods = methods;
  posPaymentTestState.orders = [];
  posPaymentTestState.payments = [];
  posPaymentTestState.financeEvents = [];
  posPaymentTestState.financeMappings = {};
  posPaymentTestState.accounts = [];
  posPaymentTestState.journals = [];
  posPaymentTestState.begins = 0;
  posPaymentTestState.commits = 0;
  posPaymentTestState.rollbacks = 0;
}

const emptyResult = { rows: [] as any[], rowCount: 0, command: "SELECT", oid: 0, fields: [] as any[] };

async function fakeClientQuery(sql: string, params: any[] = []) {
  const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
  if (normalized === "begin") {
    posPaymentTestState.begins += 1;
    return { ...emptyResult, command: "BEGIN" };
  }
  if (normalized === "commit") {
    posPaymentTestState.commits += 1;
    return { ...emptyResult, command: "COMMIT" };
  }
  if (normalized === "rollback") {
    posPaymentTestState.rollbacks += 1;
    return { ...emptyResult, command: "ROLLBACK" };
  }
  if (normalized.startsWith("select pg_advisory_xact_lock")) return emptyResult;
  if (normalized.startsWith("select 1 from branches where name=")) {
    return { ...emptyResult, rows: [{ "?column?": 1 }] };
  }
  if (normalized.startsWith("select section, data from tax_settings")) {
    return {
      ...emptyResult,
      rows: [
        { section: "vat", data: { vatRegistered: false, vatRate: 0, vatInclusive: false, applyVatToServiceCharge: false } },
        { section: "service", data: { serviceChargeEnabled: false, serviceChargeRate: 0, applyToTakeaway: false, applyToDelivery: false } },
      ],
    };
  }
  if (normalized.startsWith("select id, vat_treatment from menu_items")) {
    const ids = params[0] as string[];
    return { ...emptyResult, rows: ids.map(id => ({ id, vat_treatment: "standard" })) };
  }
  if (normalized.startsWith("select value from company_settings")) {
    return { ...emptyResult, rows: posPaymentTestState.financeMappings && Object.keys(posPaymentTestState.financeMappings).length
      ? [{ value: JSON.stringify(posPaymentTestState.financeMappings) }] : [] };
  }
  if (normalized.startsWith("select id, name, type, enabled from payment_methods")) {
    const requestedIds = new Set(params[0] as string[]);
    return {
      ...emptyResult,
      rows: posPaymentTestState.methods.filter(method => requestedIds.has(method.id) && method.enabled),
    };
  }
  if (normalized.startsWith("select coalesce(max(substring(order_no from 5)::bigint)")) {
    const lastOrderNumber = posPaymentTestState.orders.reduce((max, order) => {
      const match = String(order.order_no).match(/^ORD-(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    return { ...emptyResult, rows: [{ last_order_number: lastOrderNumber }] };
  }
  if (normalized.startsWith("insert into orders(")) {
    const [id, orderNo, date, dayOfWeek, location, tableNo, amount, status] = params;
    const order = {
      id, order_no: orderNo, date, day_of_week: dayOfWeek, location, table_no: tableNo,
      amount, status, created_at: new Date().toISOString(),
    };
    posPaymentTestState.orders.push(order);
    return { ...emptyResult, rows: [order], rowCount: 1, command: "INSERT" };
  }
  if (normalized.startsWith("insert into order_payments(")) {
    const [id, orderId, paymentMethodId, methodType, methodName, amount, tenderedAmount, changeAmount, reference] = params;
    const payment = {
      id, order_id: orderId, payment_method_id: paymentMethodId, method_type: methodType,
      method_name: methodName, amount, tendered_amount: tenderedAmount, change_amount: changeAmount, reference,
    };
    posPaymentTestState.payments.push(payment);
    return { ...emptyResult, rows: [payment], rowCount: 1, command: "INSERT" };
  }
  if (normalized.startsWith("select * from orders where id=")) {
    const order = posPaymentTestState.orders.find(candidate => candidate.id === params[0]);
    return { ...emptyResult, rows: order ? [{ ...order }] : [] };
  }
  if (normalized.startsWith("update orders set status=")) {
    const order = posPaymentTestState.orders.find(candidate => candidate.id === params[1]);
    if (order) order.status = params[0];
    return { ...emptyResult, rows: order ? [{ ...order }] : [], rowCount: order ? 1 : 0, command: "UPDATE" };
  }
  if (normalized.startsWith("select * from finance_posting_events")) {
    const [sourceType, sourceId, eventType] = params;
    const event = posPaymentTestState.financeEvents.find(candidate =>
      candidate.source_type === sourceType &&
      candidate.source_id === sourceId &&
      candidate.event_type === eventType,
    );
    return { ...emptyResult, rows: event ? [event] : [] };
  }
  if (normalized.startsWith("delete from finance_posting_events")) {
    const index = posPaymentTestState.financeEvents.findIndex(event => event.id === params[0]);
    if (index >= 0) posPaymentTestState.financeEvents.splice(index, 1);
    return { ...emptyResult, rowCount: index >= 0 ? 1 : 0, command: "DELETE" };
  }
  if (normalized.startsWith("select * from accounts for update")) {
    return { ...emptyResult, rows: posPaymentTestState.accounts };
  }
  if (normalized.startsWith("insert into journal_entries")) {
    const [id, no, date, branch, reference, description, createdBy, lines] = params;
    const journal = { id, no, date, branch, reference_no: reference, description, created_by: createdBy,
      status: "Approved", lines: JSON.parse(lines), approval_history: [] };
    posPaymentTestState.journals.push(journal);
    return { ...emptyResult, rows: [] };
  }
  if (normalized.startsWith("select * from journal_entries where id=")) {
    const journal = posPaymentTestState.journals.find(candidate => candidate.id === params[0]);
    return { ...emptyResult, rows: journal ? [journal] : [] };
  }
  if (normalized.startsWith("update accounts set balance")) {
    const account = posPaymentTestState.accounts.find(candidate => candidate.id === params[1]);
    if (account) account.balance = Number(account.balance ?? 0) + Number(params[0]);
    return { ...emptyResult, rows: account ? [account] : [] };
  }
  if (normalized.startsWith("update journal_entries set status='posted'")) {
    const journal = posPaymentTestState.journals.find(candidate => candidate.id === params[1]);
    if (journal) { journal.status = "Posted"; journal.approval_history = JSON.parse(params[0]); }
    return { ...emptyResult, rows: journal ? [journal] : [] };
  }
  if (normalized.startsWith("insert into finance_posting_events")) {
    const isPosted = normalized.includes(",$5,'posted'");
    const [id, sourceType, sourceId, eventType] = params;
    const journalId = isPosted ? params[4] : null;
    const reason = isPosted ? null : params[4];
    const payload = isPosted ? params[5] : params[5];
    const event = {
      id, source_type: sourceType, source_id: sourceId, event_type: eventType,
      journal_id: isPosted ? journalId : null,
      status: isPosted ? "Posted" : "NeedsReview", reason: isPosted ? null : reason, source_payload: JSON.parse(payload),
    };
    const existing = posPaymentTestState.financeEvents.find(candidate =>
      candidate.source_type === sourceType && candidate.source_id === sourceId && candidate.event_type === eventType);
    if (existing) Object.assign(existing, event);
    else posPaymentTestState.financeEvents.push(event);
    return { ...emptyResult, rows: [event], rowCount: 1, command: "INSERT" };
  }
  if (normalized.startsWith("update restaurant_tables")) {
    return { ...emptyResult, rows: [{ id: params[0] }], rowCount: 1, command: "UPDATE" };
  }
  if (normalized.startsWith("select * from recipes where lower(trim(menu_item))=")) {
    return emptyResult;
  }
  throw new Error(`Unhandled test SQL: ${normalized}`);
}

export const pool = {
  query: async (sql: string, params: any[] = []) => {
    const normalized = sql.replace(/\s+/g, " ").trim().toLowerCase();
    if (normalized.startsWith("select p.payment_method_id")) {
      const [from, to, location] = params;
      const grouped = new Map<string, Record<string, any>>();
      for (const payment of posPaymentTestState.payments) {
        const order = posPaymentTestState.orders.find(candidate => candidate.id === payment.order_id);
        if (!order || order.date < from || order.date > to || (location && order.location !== location)) continue;
        const key = `${payment.payment_method_id}\u0000${payment.method_type}`;
        const current = grouped.get(key) ?? {
          payment_method_id: payment.payment_method_id,
          method_type: payment.method_type,
          method_name: payment.method_name,
          amount: 0,
          tendered_amount: 0,
          change_amount: 0,
          order_count: 0,
          orderIds: new Set<string>(),
        };
        current.amount += Number(payment.amount);
        current.tendered_amount += Number(payment.tendered_amount);
        current.change_amount += Number(payment.change_amount);
        current.orderIds.add(payment.order_id);
        current.order_count = current.orderIds.size;
        grouped.set(key, current);
      }
      return {
        ...emptyResult,
        rows: [...grouped.values()].map(({ orderIds: _orderIds, ...row }) => row),
      };
    }
    if (normalized.startsWith("select count(*) filter (where p.order_id is null)")) {
      const [from, to, location] = params;
      const recordedOrderIds = new Set(posPaymentTestState.payments.map(payment => payment.order_id));
      const selectedOrders = posPaymentTestState.orders.filter(order =>
        order.date >= from && order.date <= to && (!location || order.location === location),
      );
      const unrecordedOrders = selectedOrders.filter(order => !recordedOrderIds.has(order.id));
      return {
        ...emptyResult,
        rows: [{
          order_count: unrecordedOrders.length,
          amount: unrecordedOrders.reduce((sum, order) => sum + Number(order.amount), 0),
          total_amount: selectedOrders.reduce((sum, order) => sum + Number(order.amount), 0),
        }],
      };
    }
    if (normalized.startsWith("select id, name, type from payment_methods")) {
      return { ...emptyResult, rows: posPaymentTestState.methods };
    }
    return emptyResult;
  },
  connect: async () => ({
    query: fakeClientQuery,
    release: () => undefined,
  }),
};

export const db = {};