"""Reads values as chosen lines of a running program are about to run.

The Visualise tool says which lines, and which expressions to read there. Python
calls `on_line` for those lines only, so the rest of the program runs at full speed.
"""

import ast
import dis
import json
import os
import socket
import sys
import threading
import time
from functools import cache

PORT = int(os.environ.get("VISUALISE_PYTHON_PORT", "8234"))
STARTED = time.time()

sending = threading.Lock()
connection = None
watched = {}
tool_id = None


def begin():
    """Looks before the program's own first line if the tool is already there, and later if not."""
    global connection
    connection = connect()
    if connection:
        answer(connection)
    threading.Thread(target=keep_listening, daemon=True, name="visualise").start()


def connect():
    try:
        link = socket.create_connection(("127.0.0.1", PORT), timeout=2)
    except OSError:
        return None
    return link, link.makefile("r", encoding="utf-8")


def answer(link):
    """Waits for the next set of looks and puts it in place. Returns whether there was one."""
    try:
        line = link[1].readline()
    except TimeoutError:
        return False
    except OSError:
        line = ""
    if not line:
        return False
    placed, failed = follow(json.loads(line))
    send({"ready": True, "placed": placed, "failed": failed})
    return True


def keep_listening():
    global connection
    while True:
        if connection:
            connection[0].settimeout(None)
            while answer(connection):
                pass
            follow([])
        time.sleep(0.5)
        connection = connect()


def send(message):
    link = connection
    if not link:
        return
    try:
        with sending:
            link[0].sendall((json.dumps(message) + "\n").encode())
    except OSError:
        # The tool has stopped. The program must carry on as if it had never been there.
        pass


def follow(looks):
    global watched, tool_id
    if not looks and tool_id is None:
        return [], []
    if sys.version_info < (3, 12):
        return [], ["looking at a line needs Python 3.12 or later"]
    placed, failed, wanted = [], [], {}
    for look in looks:
        try:
            statement = find_statement(look["path"], look["line"])
        except (OSError, SyntaxError, ValueError) as error:
            failed.append(f'"{look["name"]}": {error}')
            continue
        # The first line of a long statement is often not the first to run.
        for line in statement[0]:
            wanted.setdefault((look["path"], line), []).append((look, statement))
        placed.append(look["name"])
    watched = wanted
    monitoring = sys.monitoring
    if tool_id is None:
        tool_id = next(number for number in (3, 4, 5) if not monitoring.get_tool(number))
        monitoring.use_tool_id(tool_id, "visualise")
        monitoring.register_callback(tool_id, monitoring.events.LINE, on_line)
    monitoring.set_events(tool_id, monitoring.events.LINE if watched else 0)
    # Lines that were passed over earlier may be wanted now.
    monitoring.restart_events()
    return placed, failed


def find_statement(path, line):
    """The lines that a statement can begin on, and all those it can come back from without beginning again."""
    if os.path.getmtime(path) > STARTED:
        raise ValueError("the file changed after the program started, so restart the program")
    with open(path, encoding="utf-8") as file:
        tree = ast.parse(file.read())
    for node in ast.walk(tree):
        if not isinstance(node, ast.stmt) or node.lineno != line:
            continue
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            raise ValueError("that line defines something. Choose a line inside it")  # noqa: TRY004
        whole = range(line, node.end_lineno + 1)
        body = getattr(node, "body", None) or getattr(node, "cases", None)
        if not body:
            return whole, whole
        head = range(line, max(line + 1, getattr(body[0], "lineno", line + 1)))
        # Leaving a `with` comes back to its first line. Going round a loop is a new start.
        return head, whole if isinstance(node, (ast.With, ast.AsyncWith)) else head
    raise ValueError("no statement starts on that line")


@cache
def real_path(filename):
    return os.path.realpath(filename)


@cache
def starting_points(code, head, own):
    """Where in the bytecode a statement begins, which can be more than one place."""
    points = set()
    previous = None
    for start, _end, line in code.co_lines():
        # An error on its way out of a `with` also passes its first line.
        is_error = code.co_code[start] == dis.opmap["PUSH_EXC_INFO"]
        if line in head and previous not in own and not is_error:
            points.add(start)
        if line:
            previous = line
    return points


def on_line(code, line):
    looks = watched.get((real_path(code.co_filename), line))
    if not looks:
        return sys.monitoring.DISABLE
    frame = sys._getframe(1)
    for look, statement in looks:
        if frame.f_lasti in starting_points(code, *statement):
            see(look, frame)
    return None


def see(look, frame):
    names = {**frame.f_globals, **frame.f_locals}
    data, unread = {}, {}
    for key, expression in look["values"].items():
        try:
            data[key] = plain(eval(expression, names))
        except Exception as error:  # noqa: BLE001
            unread[key] = f"{type(error).__name__}: {error}"
    send({"name": look["name"], "data": data, "unread": unread})


def plain(value, depth=0):
    if value is None or isinstance(value, (bool, int)):
        return value
    if isinstance(value, float):
        # JSON has no word for infinity or not-a-number.
        return value if value - value == 0 else str(value)
    if isinstance(value, str):
        return value[:2000]
    if depth == 4:
        return "..."
    if isinstance(value, dict):
        return {str(key): plain(item, depth + 1) for key, item in list(value.items())[:200]}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [plain(item, depth + 1) for item in list(value)[:200]]
    if isinstance(value, BaseException):
        return f"{type(value).__name__}: {value}"
    if type(value).__str__ is object.__str__ and hasattr(value, "__dict__"):
        shown = {key: item for key, item in vars(value).items() if not key.startswith("_")}
        return plain(shown, depth)
    return str(value)[:2000]


if hasattr(os, "register_at_fork"):
    # A forked process has none of its parent's threads, and must not share its connection.
    os.register_at_fork(after_in_child=begin)
