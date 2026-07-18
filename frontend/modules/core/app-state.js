(function attachAppState(globalScope) {
  function createStore(initialState) {
    initialState = initialState || {};
    var state = initialState;

    function get(key, fallback) {
      return state[key] !== undefined ? state[key] : fallback;
    }
    function set(key, value) {
      state[key] = value;
      return value;
    }
    function patch(partial) {
      partial = partial || {};
      for (var k in partial) {
        if (Object.prototype.hasOwnProperty.call(partial, k)) {
          state[k] = partial[k];
        }
      }
      return state;
    }
    function snapshot() {
      var out = {};
      for (var k in state) {
        if (Object.prototype.hasOwnProperty.call(state, k)) {
          out[k] = state[k];
        }
      }
      return out;
    }
    return { state: state, get: get, set: set, patch: patch, snapshot: snapshot };
  }
  globalScope.AppState = globalScope.AppState || {};
  globalScope.AppState.createStore = createStore;
})(window);
