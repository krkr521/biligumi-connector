import ts from "typescript";

const typeModifiers = new Set([
  ts.SyntaxKind.AbstractKeyword, ts.SyntaxKind.OverrideKeyword, ts.SyntaxKind.ReadonlyKeyword,
  ts.SyntaxKind.PrivateKeyword, ts.SyntaxKind.ProtectedKeyword, ts.SyntaxKind.PublicKeyword,
]);

function isTypeDeclaration(node) {
  if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)
    || node.modifiers?.some(token => token.kind === ts.SyntaxKind.DeclareKeyword)) return true;
  if (ts.isModuleDeclaration(node) && node.body) {
    return ts.isModuleBlock(node.body)
      ? node.body.statements.every(isTypeDeclaration)
      : isTypeDeclaration(node.body);
  }
  if (ts.isImportDeclaration(node)) {
    if (node.importClause?.isTypeOnly) return true;
    if (node.importClause?.name) return false;
    const entries = node.importClause?.namedBindings?.elements;
    return !!entries?.length && entries.every(entry => entry.isTypeOnly);
  }
  if (ts.isExportDeclaration(node)) {
    const entries = node.exportClause?.elements;
    return node.isTypeOnly || (!!entries?.length && entries.every(entry => entry.isTypeOnly));
  }
  return false;
}

// Only the type syntax is removed. Preserve source indentation, comments,
// literal contents and the connector's insertion points. All offsets come
// from the locked TypeScript parser, in UTF-16 like String.prototype.slice.
export function eraseTypes(path, text) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
  if (file.parseDiagnostics.length) {
    throw new Error(path + ": " + ts.flattenDiagnosticMessageText(file.parseDiagnostics[0].messageText, "\n"));
  }
  const ranges = [];
  function visit(node) {
    if (isTypeDeclaration(node) || ts.isIndexSignatureDeclaration(node)
      || ts.isPropertyDeclaration(node) && node.modifiers?.some(token => token.kind === ts.SyntaxKind.AbstractKeyword)
      || (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node)
        || ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) && !node.body
      || ts.isHeritageClause(node) && node.token === ts.SyntaxKind.ImplementsKeyword) {
      // Keep the newline after a leading // comment if another token follows
      // on the declaration's last line. Otherwise drop redundant blank lines.
      const trivia = text.slice(node.pos, node.getStart(file));
      const comments = trivia.trimEnd();
      const keepGap = comments && node.end < text.length && !/[\r\n]/.test(text[node.end]);
      ranges.push([node.pos + (keepGap ? trivia.length : comments.length), node.end]);
      return;
    }
    if (ts.isModuleDeclaration(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      throw new Error("Only type-only namespaces, imports and exports are supported in " + path);
    }
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
      let operand = node.expression;
      while (ts.isNonNullExpression(operand)) operand = operand.expression;
      ranges.push([node.expression.end, node.end, ts.isNumericLiteral(operand)]);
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
      const colon = node.getChildren(file).find(token => token.kind === ts.SyntaxKind.ColonToken);
      if (!colon) throw new Error("Unsupported type annotation in " + path);
      ranges.push([colon.getStart(file), node.type.end]);
    }
    if (node.typeParameters || node.typeArguments) {
      const tokens = node.getChildren(file);
      const open = tokens.find(token => token.kind === ts.SyntaxKind.LessThanToken);
      const close = tokens.find(token => token.kind === ts.SyntaxKind.GreaterThanToken);
      ranges.push([open.getStart(file), close.end]);
    }
    if (node.parameters?.[0]?.name.text === "this") {
      const [first, next] = node.parameters;
      ranges.push([first.getStart(file), next ? next.getStart(file) : node.parameters.end]);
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
  for (const [start, end, numeric] of ranges.sort(([a], [b]) => a - b)) {
    result += text.slice(cursor, start);
    cursor = end;
    // Consume only redundant horizontal space. Never rewrite the text of
    // strings/templates, or join identifiers in expressions such as key!in(obj).
    if (!result || /[ \t\r\n]$/.test(result)) {
      while (/[ \t]/.test(text.charAt(cursor))) cursor++;
    } else if (/[$\p{ID_Continue}]$/u.test(result) && /^[$\p{ID_Continue}]/u.test(text.slice(cursor))
      || numeric && text[cursor] === ".") {
      result += " ";
    }
  }
  return (result + text.slice(cursor)).replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();
}
