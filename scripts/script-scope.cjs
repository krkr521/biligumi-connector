"use strict";

const ts = require("typescript");

// The extension's wrapper encloses the connector IIFE. Bindings in either
// block can shadow the runtime in the installed script's outer IIFE.
function isConnectorWrapper(node) {
  return ts.isBlock(node) && ts.isFunctionDeclaration(node.parent)
    && node.parent.name?.text === "runUserscriptConnector" && isScriptScope(node.parent.parent);
}

function isScriptScope(node) {
  if (ts.isSourceFile(node) || isConnectorWrapper(node)) return true;
  if (!ts.isBlock(node)) return false;
  let scope = node.parent;
  if (!ts.isFunctionExpression(scope) && !ts.isArrowFunction(scope)) return false;
  while (ts.isParenthesizedExpression(scope.parent)) scope = scope.parent;
  const call = scope.parent;
  if (!ts.isCallExpression(call) || call.expression !== scope || !ts.isExpressionStatement(call.parent)) return false;
  const container = call.parent.parent;
  return ts.isSourceFile(container) || isConnectorWrapper(container);
}

module.exports = { isScriptScope };
