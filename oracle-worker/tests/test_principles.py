"""Every prompt of server/ sets principles and nothing else (server/principles.py, ../CLAUDE.md). When this fails, shorten the prompt."""
import ast
import pathlib
import re

SERVER = pathlib.Path(__file__).resolve().parent.parent / "server"
LINE_MAX = 120
PARAGRAPH_MAX = 280
# Kept alike with Plutto's chat, not ours to reword (its first lines say so).
MIRRORED = {"reply.py"}
ORDER = re.compile(r"\b(?:never|do not|don't|always|must|only when|answer|reply|say|write|keep|use only|treat)\b", re.I)
EXAMPLE = re.compile(r"\b(?:e\.g\.|for example|for instance|such as)", re.I)


def _text(n):
    """A text as it is written, a + b joined and what is filled in left as one mark."""
    if isinstance(n, ast.Constant) and isinstance(n.value, str):
        return n.value
    if isinstance(n, ast.JoinedStr):
        return "".join(v.value if isinstance(v, ast.Constant) else "…" for v in n.values)
    if isinstance(n, ast.BinOp) and isinstance(n.op, ast.Add):
        a, b = _text(n.left), _text(n.right)
        return None if a is None and b is None else (a or "…") + (b or "…")
    return None


def _texts(tree):
    docs = {id(n.body[0]) for n in ast.walk(tree)
            if isinstance(n, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and n.body and isinstance(n.body[0], ast.Expr)}
    todo = [tree]
    while todo:
        n = todo.pop()
        if id(n) in docs:
            continue
        s = _text(n)
        if s is not None:
            yield n.lineno, s
        else:
            todo.extend(ast.iter_child_nodes(n))


def _files():
    return [(p, ast.parse(p.read_text(encoding="utf-8"))) for p in sorted(SERVER.glob("*.py")) if p.name not in MIRRORED]


def test_every_principle_is_one_short_line():
    found = 0
    for path, tree in _files():
        for n in tree.body:
            if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "").endswith("_PRINCIPLES"):
                for line in ast.literal_eval(n.value):
                    found += 1
                    assert len(line) <= LINE_MAX and "\n" not in line and line.endswith("."), f"{path.name}: {line}"
                    assert not EXAMPLE.search(line) and '"' not in line and "because" not in line, f"{path.name}: {line}"
    assert found >= 15


def test_no_prompt_is_a_paragraph_of_orders():
    # A line of a prompt, not the whole of it: principles stand on lines of their own.
    wrong = [f"{path.name}:{at} {line[:90]}" for path, tree in _files() for at, s in _texts(tree) for line in s.split("\n")
             if len(ORDER.findall(line)) >= 3 and (len(line) > PARAGRAPH_MAX or EXAMPLE.search(line))]
    assert wrong == []
