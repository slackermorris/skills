/** Everything recorded in one run, in time order, counted in milliseconds from the first of it. */
export function eventsOf(run, prepare) {
  const spans = structuredClone(run.spans);
  prepare?.(spans);
  const starts = [...run.observations.map(({ at }) => at), ...spans.map(({ start }) => start)];
  const zero = starts.reduce((least, at) => Math.min(least, at), Infinity);
  for (const span of spans) {
    span.start -= zero;
    span.end -= zero;
  }
  const seen = observed(run).map((event) => ({ ...event, at: event.at - zero }));
  return inOrder([...seen, ...reported(spans)]);
}

/** What the run itself saw. Each trace starts with its request and ends with the reply. */
const observed = ({ observations }) =>
  observations.map((event) => ({
    ...event,
    order: { sent: -1, answered: Infinity }[event.kind] ?? 0,
  }));

/** What the app reported: the start and end of each span, and any error where it began. */
function reported(spans) {
  const events = [];
  for (const [traceId, trace] of Map.groupBy(spans, (span) => span.traceId)) {
    const known = new Set(trace.map(({ id }) => id));
    const children = Map.groupBy(trace, ({ parentId }) =>
      known.has(parentId) ? parentId : undefined,
    );
    const errors = errorsIn(trace);
    const add = (span, kind, at, more) =>
      events.push({ kind, at, span, traceId, order: events.length, ...more });
    const visit = (span) => {
      add(span, 'start', span.start);
      const inside = children.get(span.id) ?? [];
      for (const child of inside.toSorted((a, b) => a.start - b.start || a.end - b.end)) {
        visit(child);
      }
      if (errors.has(span.id)) add(span, 'error', span.end, errors.get(span.id));
      add(span, 'end', span.end);
    };
    for (const root of (children.get(undefined) ?? []).toSorted((a, b) => a.start - b.start)) {
      visit(root);
    }
  }
  return events;
}

/** An error passes up through every span around it, so only the innermost one says where it began. */
function errorsIn(trace) {
  const found = new Map();
  for (const span of trace) {
    const thrown = span.events.find(({ name }) => name === 'exception')?.attributes;
    if (!span.failed || !thrown) continue;
    found.set(span.id, {
      error: [thrown['exception.type'], thrown['exception.message']].filter(Boolean).join(': '),
      stack: thrown['exception.stacktrace'],
    });
  }
  const parentOf = new Map(trace.map(({ id, parentId }) => [id, parentId]));
  for (const id of found.keys()) {
    for (let above = parentOf.get(id); above; above = parentOf.get(above)) found.delete(above);
  }
  return found;
}

/**
 * Orders everything by time. Some clocks only tick once a millisecond, so on a
 * tie the trace that moved last keeps going, and its own events stay in order.
 */
function inOrder(events) {
  const waiting = [...Map.groupBy(events, ({ traceId }) => traceId).values()];
  for (const own of waiting) own.sort((a, b) => a.at - b.at || a.order - b.order);
  const ordered = [];
  let current;
  while (ordered.length < events.length) {
    const next = Math.min(...waiting.filter((own) => own.length).map(([first]) => first.at));
    if (current?.[0]?.at !== next) current = waiting.find((own) => own[0]?.at === next);
    ordered.push(current.shift());
  }
  return ordered;
}
