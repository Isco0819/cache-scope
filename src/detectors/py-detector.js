import { spawn } from 'node:child_process';

// Inline Python script — uses stdlib ast only, no external deps.
const PY_SCRIPT = `
import ast, json, sys

def check_file(path):
    try:
        source = open(path, encoding='utf-8').read()
        tree = ast.parse(source, filename=path)
    except Exception:
        return []

    findings = []

    class Visitor(ast.NodeVisitor):
        def __init__(self):
            self.loop_depth = 0

        def _is_messages_create(self, node):
            if not isinstance(node, ast.Call):
                return False
            f = node.func
            return (
                isinstance(f, ast.Attribute)
                and f.attr in ('create', 'stream')
                and isinstance(f.value, ast.Attribute)
                and f.value.attr == 'messages'
            )

        def _has_cache_control(self, node):
            for child in ast.walk(node):
                if isinstance(child, ast.keyword) and child.arg == 'cache_control':
                    return True
                if isinstance(child, ast.Constant) and child.value == 'cache_control':
                    return True
                if isinstance(child, ast.Dict):
                    for k in child.keys:
                        if isinstance(k, ast.Constant) and k.value == 'cache_control':
                            return True
            return False

        def visit_For(self, node):
            self.loop_depth += 1
            self.generic_visit(node)
            self.loop_depth -= 1

        def visit_While(self, node):
            self.loop_depth += 1
            self.generic_visit(node)
            self.loop_depth -= 1

        def visit_Call(self, node):
            if self._is_messages_create(node):
                self._check_call(node)
            self.generic_visit(node)

        def _check_call(self, node):
            line = node.lineno
            kws = {kw.arg: kw.value for kw in node.keywords}

            # Detector 1: system is a plain string
            system = kws.get('system')
            if system is not None:
                if isinstance(system, ast.Constant) and isinstance(system.value, str):
                    findings.append({
                        'rule': 'missing-cache-control',
                        'severity': 'error',
                        'file': path,
                        'line': line,
                        'message': 'system prompt is a plain string — cache never activates',
                        'tokenMultiplier': 'xN (full re-encode every call)',
                        'fix': 'system=[{"type":"text","text":PROMPT,"cache_control":{"type":"ephemeral"}}]',
                    })
                elif isinstance(system, ast.List) and not self._has_cache_control(system):
                    findings.append({
                        'rule': 'missing-cache-control',
                        'severity': 'error',
                        'file': path,
                        'line': line,
                        'message': 'system list has no cache_control block — cache never activates',
                        'tokenMultiplier': 'xN (full re-encode every call)',
                        'fix': 'Add cache_control={"type":"ephemeral"} to last system content block',
                    })

            # Detector 3: loop with reconstructed messages
            if self.loop_depth > 0:
                messages = kws.get('messages')
                if messages is not None and isinstance(messages, (ast.BinOp, ast.Name, ast.Subscript, ast.IfExp)):
                    findings.append({
                        'rule': 'loop-history-reconstruction',
                        'severity': 'error',
                        'file': path,
                        'line': line,
                        'message': 'messages.create called inside a loop with a rebuilt messages variable — history re-encoded every iteration',
                        'tokenMultiplier': 'xO(n^2) total input tokens across n turns',
                        'fix': 'Keep a stable cached prefix; pass only new messages each turn',
                    })

    Visitor().visit(tree)
    return findings

print(json.dumps(check_file(sys.argv[1])))
`;

export async function detectInPython(filePath) {
  return new Promise(resolve => {
    const proc = spawn('python3', ['-c', PY_SCRIPT, filePath], { timeout: 15_000 });

    let out = '';
    proc.stdout.on('data', d => { out += d; });
    proc.on('error', () => resolve([]));
    proc.on('close', code => {
      if (code !== 0) { resolve([]); return; }
      try {
        const result = JSON.parse(out.trim());
        resolve(Array.isArray(result) ? result : []);
      } catch {
        resolve([]);
      }
    });
  });
}
