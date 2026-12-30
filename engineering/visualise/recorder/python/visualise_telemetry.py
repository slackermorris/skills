"""Makes a Python app send OpenTelemetry, without changing the app.

VISUALISE_TRACE names functions to report as well as libraries, separated by
commas: "shop.orders:place_order,shop.stock:Stock.take".
"""

import asyncio
import inspect
import os
import sys
import threading
from importlib.metadata import entry_points

import wrapt
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import SpanProcessor, TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor


class WhereItRan(SpanProcessor):
    def on_start(self, span, parent_context=None):
        span.set_attribute("process.pid", os.getpid())
        span.set_attribute("thread.name", threading.current_thread().name)
        span.set_attribute("thread.id", threading.get_native_id())
        try:
            task = asyncio.current_task()
        except RuntimeError:
            return
        if task:
            span.set_attribute("asyncio.task.name", task.get_name())


def describe(value):
    """Large or structured values are left out. None is kept, because it is often the answer."""
    if value is None:
        return "None"
    if isinstance(value, (bool, int, float)):
        return value
    return value[:200] if isinstance(value, str) else None


def record(span, name, value):
    described = describe(value)
    if described is not None:
        span.set_attribute(name, described)


def report(target):
    module, _, name = target.strip().partition(":")
    tracer = trace.get_tracer("visualise")

    def record_arguments(span, wrapped, args, kwargs):
        try:
            arguments = inspect.signature(wrapped).bind(*args, **kwargs).arguments
        except (TypeError, ValueError):
            return
        for argument, value in arguments.items():
            record(span, f"argument.{argument}", value)

    @wrapt.decorator
    def traced(wrapped, instance, args, kwargs):
        if inspect.iscoroutinefunction(wrapped):

            async def run():
                with tracer.start_as_current_span(name) as span:
                    record_arguments(span, wrapped, args, kwargs)
                    result = await wrapped(*args, **kwargs)
                    record(span, "returned", result)
                    return result

            return run()
        with tracer.start_as_current_span(name) as span:
            record_arguments(span, wrapped, args, kwargs)
            result = wrapped(*args, **kwargs)
            record(span, "returned", result)
            return result

    def wrap(loaded):
        wrapt.wrap_object(loaded, name, lambda function: traced(function))

    wrapt.register_post_import_hook(wrap, module)


endpoint = os.environ.get("OTEL_EXPORTER_OTLP_ENDPOINT", "http://127.0.0.1:4318")
provider = TracerProvider(
    resource=Resource.create({"service.name": os.environ.get("OTEL_SERVICE_NAME", "python")})
)
provider.add_span_processor(WhereItRan())
provider.add_span_processor(
    BatchSpanProcessor(
        OTLPSpanExporter(endpoint=f"{endpoint}/v1/traces"), schedule_delay_millis=200
    )
)
trace.set_tracer_provider(provider)

for entry_point in entry_points(group="opentelemetry_instrumentor"):
    # One library that cannot be reported must not hide the rest.
    try:
        entry_point.load()().instrument()
    except Exception as error:  # noqa: BLE001
        print(
            f"visualise: {entry_point.name} may be only partly reported: {error}",
            file=sys.stderr,
        )

for target in filter(None, os.environ.get("VISUALISE_TRACE", "").split(",")):
    report(target)
