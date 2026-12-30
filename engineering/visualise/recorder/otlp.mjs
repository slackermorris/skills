// Reads OpenTelemetry trace exports, in either of the two encodings apps send, into plain spans.

export function readSpans(body, contentType = '') {
  return contentType.includes('json') ? fromJson(JSON.parse(body)) : fromProtobuf(body);
}

const milliseconds = (nanoseconds) => Number(BigInt(nanoseconds) / 1000n) / 1000;

function fromJson({ resourceSpans = [] }) {
  const attributes = (list = []) =>
    Object.fromEntries(list.map(({ key, value }) => [key, jsonValue(value)]));
  return resourceSpans.flatMap(({ resource, scopeSpans = [] }) =>
    scopeSpans.flatMap(({ spans = [] }) =>
      spans.map((span) => ({
        id: span.spanId,
        traceId: span.traceId,
        parentId: span.parentSpanId || undefined,
        name: span.name,
        start: milliseconds(span.startTimeUnixNano),
        end: milliseconds(span.endTimeUnixNano),
        failed: span.status?.code === 2,
        attributes: attributes(span.attributes),
        resource: attributes(resource?.attributes),
        events: (span.events ?? []).map((event) => ({
          name: event.name,
          attributes: attributes(event.attributes),
        })),
      })),
    ),
  );
}

function jsonValue(value = {}) {
  if ('intValue' in value) return Number(value.intValue);
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(jsonValue);
  return Object.values(value)[0];
}

// Field numbers below come from opentelemetry-proto's trace.proto, resource.proto and common.proto.

function fromProtobuf(body) {
  return all(body, 1).flatMap((resourceSpans) => {
    const resource = attributes(all(resourceSpans, 1)[0], 1);
    return all(resourceSpans, 2).flatMap((scopeSpans) =>
      all(scopeSpans, 2).map((span) => protobufSpan(span, resource)),
    );
  });
}

function protobufSpan(span, resource) {
  const [status] = all(span, 15);
  return {
    id: hex(all(span, 2)[0]),
    traceId: hex(all(span, 1)[0]),
    parentId: hex(all(span, 4)[0]) || undefined,
    name: text(all(span, 5)[0]),
    start: milliseconds(all(span, 7)[0].readBigUInt64LE()),
    end: milliseconds(all(span, 8)[0].readBigUInt64LE()),
    failed: Boolean(status) && Number(all(status, 3)[0] ?? 0) === 2,
    attributes: attributes(span, 9),
    resource,
    events: all(span, 11).map((event) => ({
      name: text(all(event, 2)[0]),
      attributes: attributes(event, 3),
    })),
  };
}

const text = (bytes) => bytes?.toString('utf8') ?? '';
const hex = (bytes) => bytes?.toString('hex') ?? '';

function attributes(message, field) {
  if (!message) return {};
  return Object.fromEntries(
    all(message, field).map((pair) => [text(all(pair, 1)[0]), protobufValue(all(pair, 2)[0])]),
  );
}

function protobufValue(message) {
  const [first] = message ? fields(message) : [];
  if (!first) return undefined;
  switch (first.number) {
    case 1:
      return text(first.value);
    case 2:
      return first.value === 1n;
    case 3:
      return Number(BigInt.asIntN(64, first.value));
    case 4:
      return first.value.readDoubleLE();
    case 5:
      return all(first.value, 1).map(protobufValue);
    default:
      return hex(first.value);
  }
}

const all = (message, number) =>
  fields(message)
    .filter((field) => field.number === number)
    .map(({ value }) => value);

/** Splits a message into numbered fields: a BigInt for varints, otherwise the raw bytes. */
function fields(message) {
  const found = [];
  let at = 0;
  const varint = () => {
    let value = 0n;
    for (let shift = 0n; ; shift += 7n) {
      if (at >= message.length) throw new Error('Telemetry ended in the middle of a number');
      const byte = message[at++];
      value |= BigInt(byte & 127) << shift;
      if (byte < 128) return value;
    }
  };
  while (at < message.length) {
    const tag = Number(varint());
    const type = tag & 7;
    if (type === 0) {
      found.push({ number: tag >> 3, value: varint() });
      continue;
    }
    const size = { 1: 8, 2: 0, 5: 4 }[type];
    if (size === undefined) throw new Error(`Unknown telemetry field type ${type}`);
    const end = (type === 2 ? Number(varint()) : size) + at;
    if (end > message.length) throw new Error('Telemetry ended in the middle of a field');
    found.push({ number: tag >> 3, value: message.subarray(at, end) });
    at = end;
  }
  return found;
}
