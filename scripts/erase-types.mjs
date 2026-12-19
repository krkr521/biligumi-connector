import ts from "typescript";

const typeModifiers = new Set([
  ts.SyntaxKind.AbstractKeyword, ts.SyntaxKind.OverrideKeyword, ts.SyntaxKind.ReadonlyKeyword,
  ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword, ts.SyntaxKind.PublicKeyword,
]);
const lineBreak = /[\r\n\u2028\u2029]/;

function isTypeDeclaration(node) {
  if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)
    || node.modifiers?.some(token => token.kind === ts.SyntaxKind.DeclareKeyword)) return true;
  if (ts.isModuleDeclaration(node) && node.body) {
    return ts.isModuleBlock(node.body)
      ? node.body.statements.every(isTypeDeclaration)
      : isTypeDeclaration(node.body);
  }
  // With verbatimModuleSyntax, inline type specifiers preserve module side effects.
  if (ts.isImportDeclaration(node)) return node.importClause?.isTypeOnly === true;
  if (ts.isExportDeclaration(node)) return node.isTypeOnly;
  return false;
}

function isErasedDeclaration(node) {
  return isTypeDeclaration(node) || ts.isIndexSignatureDeclaration(node)
    || ts.isPropertyDeclaration(node) && node.modifiers?.some(token => token.kind === ts.SyntaxKind.AbstractKeyword)
    || (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node)
      || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) && !node.body
    || ts.isHeritageClause(node) && node.token === ts.SyntaxKind.ImplementsKeyword;
}

function needsTerminator(node) {
  if (ts.isIfStatement(node)) return needsTerminator(node.elseStatement || node.thenStatement);
  if (ts.isIterationStatement(node, false) || ts.isLabeledStatement(node) || ts.isWithStatement(node)) {
    return ts.isDoStatement(node) || needsTerminator(node.statement);
  }
  return ts.isExpressionStatement(node) || ts.isVariableStatement(node)
    || ts.isReturnStatement(node) || ts.isThrowStatement(node)
    || ts.isBreakStatement(node) || ts.isContinueStatement(node) || ts.isDebuggerStatement(node)
    || ts.isPropertyDeclaration(node);
}

// Only the type syntax is removed. Preserve source indentation, comments,
// literal contents and the connector's insertion points. All offsets come
// from the locked TypeScript parser, in UTF-16 like String.prototype.slice.
export function eraseTypes(path, text) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (file.parseDiagnostics.length) {
    throw new Error(path + ": " + ts.flattenDiagnosticMessageText(file.parseDiagnostics[0].messageText, "\n"));
  }
  const ranges = [];
  // Erasing a declaration or a trailing assertion can join statements
  // even across a newline (for example, "arr as unknown" then "[0]"). Place
  // the missing terminator before any trailing comment on the prior line.
  function visit(node) {
    const siblings = node.statements || (ts.isClassLike(node) && node.members);
    if (siblings) {
      for (let i = 1; i < siblings.length; i++) {
        const previous = siblings[i - 1];
        if (text[previous.end - 1] !== ";" && !isErasedDeclaration(previous) && needsTerminator(previous)) {
          ranges.push([previous.end, previous.end, false, ";"]);
        }
      }
    }
    if (isErasedDeclaration(node)) {
      // Keep the newline after a leading // comment if another token follows
      // on the declaration's last line. Otherwise drop redundant blank lines.
      const trivia = text.slice(node.pos, node.getStart(file));
      const comments = trivia.trimEnd();
      const keepGap = comments && node.end < text.length && !/[\r\n]/.test(text[node.end]);
      const start = node.pos + (keepGap ? trivia.length : comments.length);
      ranges.push([start, node.end]);
      return;
    }
    if (ts.isModuleDeclaration(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      throw new Error("Only type-only namespaces, 'import type' and 'export type' are supported in " + path);
    }
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
      // The assertion can group a sum before a following multiplication,
      // or force left grouping even between two exponentiation operators.
      // JS also requires parentheses around a unary exponentiation base.
      // Check the parent so this works for nested assertions and await.
      const powerBase = ts.isBinaryExpression(node.parent) && node.parent.left === node
        && node.parent.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskToken;
      if (powerBase || ts.isBinaryExpression(node.expression)) {
        const start = node.expression.getStart(file);
        const end = node.expression.end;
        ranges.push([start, start, false, "("], [end, end, false, ")"]);
      }
      let operand = node.expression;
      while (ts.isNonNullExpression(operand)) operand = operand.expression;
      // Leading trivia on the operator and on its type can carry independent
      // comments. Keep both, including line breaks following a // comment.
      const [, assertion] = node.getChildren(file);
      const before = text.slice(node.expression.end, assertion.getStart(file));
      const after = node.type ? text.slice(assertion.end, node.type.getStart(file)) : "";
      const start = before.trim() ? assertion.getStart(file) : node.expression.end;
      if (after.trim()) ranges.push([start, assertion.end], [node.type.getStart(file), node.end]);
      else ranges.push([start, node.end, ts.isNumericLiteral(operand)]);
      visit(node.expression);
      return;
    }
    if (ts.isTypeAssertionExpression(node)) {
      throw new Error("Angle-bracket type assertions are not erasable in " + path + ". Use 'as' instead.");
    }
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
    if (ts.isTypeParameterDeclaration(node) || ts.isParameter(node) && node.name.text === "this") return;
    if (ts.isParameter(node) && node.modifiers?.length) {
      throw new Error("Parameter properties require runtime transformation in " + path);
    }
    if (node.type) {
      const tokens = node.getChildren(file);
      const colon = tokens.find(token => token.kind === ts.SyntaxKind.ColonToken);
      if (!colon) throw new Error("Unsupported type annotation in " + path);
      // JS forbids a line break before =>. Keep comments and newlines
      // between the parameter list and return annotation inside the list.
      const close = ts.isArrowFunction(node) && tokens.find(token => token.kind === ts.SyntaxKind.CloseParenToken);
      const gap = close && text.slice(close.end, colon.getStart(file));
      if (gap && lineBreak.test(gap)) ranges.push([close.getStart(file), node.type.end, false, gap + ")"]);
      else ranges.push([colon.getStart(file), node.type.end]);
    }
    if (node.typeParameters || node.typeArguments) {
      const tokens = node.getChildren(file);
      const open = tokens.find(token => token.kind === ts.SyntaxKind.LessThanToken);
      const close = tokens.find(token => token.kind === ts.SyntaxKind.GreaterThanToken);
      // Likewise, dropping <T> must not expose a newline after return,
      // yield, throw or async. Move the opening parenthesis ahead of it.
      const paren = ts.isArrowFunction(node) && tokens.find(token => token.kind === ts.SyntaxKind.OpenParenToken);
      const gap = paren && text.slice(close.end, paren.getStart(file));
      if (gap && lineBreak.test(gap)) ranges.push([open.getStart(file), paren.end, false, "(" + gap]);
      else ranges.push([open.getStart(file), close.end]);
    }
    if (node.parameters?.[0]?.name.text === "this") {
      const [first, next] = node.parameters;
      const end = next && text.slice(next.pos, next.getStart(file)).trim() ? next.pos : next?.getStart(file);
      ranges.push([first.getStart(file), end ?? node.parameters.end]);
    }
    if (ts.isParameter(node) || ts.isPropertyDeclaration(node) || ts.isMethodDeclaration(node)
        || ts.isVariableDeclaration(node)) {
      const mark = node.questionToken || node.exclamationToken;
      if (mark) ranges.push([mark.getStart(file), mark.end]);
    }
    for (const modifier of node.modifiers || []) {
      if (typeModifiers.has(modifier.kind)) {
        ranges.push([modifier.getStart(file), modifier.end]);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);

  let result = "";
  let cursor = 0;
  for (const [start, end, numeric, replacement] of ranges.sort(([a], [b]) => a - b)) {
    result += text.slice(cursor, start);
    cursor = end;
    if (replacement) {
      result += replacement;
      continue;
    }
    // Consume only redundant horizontal space. Never rewrite the text of
    // strings/templates, or join identifiers in expressions such as key!in(obj).
    // An identifier ending in a Unicode code point escape ends with a literal }.
    if (!result || /[ \t\r\n]$/.test(result)) {
      while (/[ \t]/.test(text.charAt(cursor))) cursor++;
    } else if (/[$/}\p{ID_Continue}]$/u.test(result) && /^[$\p{ID_Continue}]/u.test(text.slice(cursor))
      || numeric && text[cursor] === ".") {
      result += " ";
    }
  }
  return (result + text.slice(cursor)).replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();
}
