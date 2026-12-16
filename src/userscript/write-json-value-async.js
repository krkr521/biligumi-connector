  function writeJsonValueAsync(key, value) {
    writeJsonValue(key, value);
    return Promise.resolve();
  }
