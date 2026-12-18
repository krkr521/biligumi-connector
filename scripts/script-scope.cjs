"use strict";

const ts = require("typescript");

// Only the installed script's outer IIFE and the connector IIFE directly in
// the extension's runUserscriptConnector share the assembled script's names.
function isScriptScope(node) {
  if (ts.isSourceFile(node)) return true;
  if (!ts.isBlock(node)) return false;
  let scope = node.parent;
  if (!ts.isFunctionExpression(scope) && !ts.isArrowFunction(scope)) return false;
  while (ts.isParenthesizedExpression(scope.parent)) scope = scope.parent;
  const call = scope.parent;
  if (!ts.isCallExpression(call) || call.expression !== scope || !ts.isExpressionStatement(call.parent)) return false;
  const container = call.parent.parent;
  return ts.isSourceFile(container)
    || (ts.isBlock(container) && ts.isFunctionDeclaration(container.parent)
      && container.parent.name?.text === "runUserscriptConnector" && isScriptScope(container.parent.parent));
}

module.exports = { isScriptScope };
