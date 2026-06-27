import { Project, SyntaxKind } from 'ts-morph';

const LOOP_KINDS = new Set([
  SyntaxKind.ForStatement,
  SyntaxKind.ForOfStatement,
  SyntaxKind.ForInStatement,
  SyntaxKind.WhileStatement,
  SyntaxKind.DoStatement,
]);

const VOLATILE_KINDS = new Set([
  SyntaxKind.Identifier,
  SyntaxKind.PropertyAccessExpression,
  SyntaxKind.CallExpression,
  SyntaxKind.TemplateExpression,
  SyntaxKind.ElementAccessExpression,
]);

const STRING_KINDS = new Set([
  SyntaxKind.StringLiteral,
  SyntaxKind.NoSubstitutionTemplateLiteral,
  SyntaxKind.TemplateExpression,
]);

function isMessagesCreate(call) {
  return /\.messages\.(create|stream)\s*$/.test(call.getExpression().getText());
}

function isInLoop(node) {
  let cur = node.getParent();
  while (cur) {
    if (LOOP_KINDS.has(cur.getKind())) return true;
    cur = cur.getParent();
  }
  return false;
}

function getPropValue(obj, name) {
  const prop = obj.getProperty(name);
  if (!prop || prop.getKind() !== SyntaxKind.PropertyAssignment) return null;
  return prop.getInitializer() ?? null;
}

function textHasCacheControl(node) {
  return node.getText().includes('cache_control');
}

export function detectInTsJs(filePath) {
  const project = new Project({
    skipAddingFilesFromTsConfig: true,
    compilerOptions: { allowJs: true, noEmit: true, skipLibCheck: true },
  });

  let src;
  try {
    src = project.addSourceFileAtPath(filePath);
  } catch {
    return [];
  }

  const findings = [];

  for (const call of src.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    if (!isMessagesCreate(call)) continue;

    const line = call.getStartLineNumber();
    const args = call.getArguments();
    if (!args.length) continue;

    const config = args[0];
    if (config.getKind() !== SyntaxKind.ObjectLiteralExpression) continue;

    // ── Detector 1: system prompt without cache_control ──────────────────────
    const system = getPropValue(config, 'system');
    if (system) {
      const k = system.getKind();
      if (STRING_KINDS.has(k)) {
        findings.push({
          rule: 'missing-cache-control',
          severity: 'error',
          file: filePath,
          line,
          message: 'system prompt is a plain string — Anthropic re-encodes it every call, cache never activates',
          tokenMultiplier: '×N (full re-encode every call)',
          fix: 'system: [{ type: "text", text: YOUR_PROMPT, cache_control: { type: "ephemeral" } }]',
        });
      } else if (k === SyntaxKind.ArrayLiteralExpression && !textHasCacheControl(system)) {
        findings.push({
          rule: 'missing-cache-control',
          severity: 'error',
          file: filePath,
          line,
          message: 'system array has no cache_control block — cache never activates',
          tokenMultiplier: '×N (full re-encode every call)',
          fix: 'Add cache_control: { type: "ephemeral" } to the last element of the system array',
        });
      }
    }

    // ── Detectors 2 & 3: messages array ──────────────────────────────────────
    const messages = getPropValue(config, 'messages');
    if (!messages || messages.getKind() !== SyntaxKind.ArrayLiteralExpression) continue;

    const elements = messages.getElements();

    // Detector 2: volatile content before first cache_control marker
    let seenCacheMarker = false;
    let volatileBeforeCache = false;

    for (const el of elements) {
      if (el.getKind() === SyntaxKind.SpreadElement) {
        if (!seenCacheMarker) volatileBeforeCache = true;
        continue;
      }
      if (el.getKind() !== SyntaxKind.ObjectLiteralExpression) continue;

      if (textHasCacheControl(el)) {
        seenCacheMarker = true;
      } else if (!seenCacheMarker) {
        const contentVal = getPropValue(el, 'content');
        if (contentVal && VOLATILE_KINDS.has(contentVal.getKind())) {
          volatileBeforeCache = true;
        }
      }
    }

    if (volatileBeforeCache && seenCacheMarker) {
      findings.push({
        rule: 'volatile-before-stable',
        severity: 'warning',
        file: filePath,
        line,
        message: 'volatile (dynamic) content appears before the first cache_control marker — cache boundary shifts every call',
        tokenMultiplier: '×2 wasted (cache invalidated each turn)',
        fix: 'Reorder: put cache_control-marked stable blocks before dynamic user-message content',
      });
    }

    // Detector 3: spread-reconstructed inside a loop
    const hasSpread = elements.some(el => el.getKind() === SyntaxKind.SpreadElement);
    if (isInLoop(call) && hasSpread) {
      findings.push({
        rule: 'loop-history-reconstruction',
        severity: 'error',
        file: filePath,
        line,
        message: 'messages array spread-reconstructed inside a loop — cache busted every iteration',
        tokenMultiplier: '×O(n²) total input tokens across n turns',
        fix: 'Keep a stable cached prefix; append only new messages each turn via a separate array',
      });
    }
  }

  return findings;
}
