(function attachAppState(globalScope) {
  function createStore(initialState = {}) {
    const state = { ...initialState };

    function get(key, fallback = undefined) {
      return key in state ? state[key] : fallback;
    }

    function set(key, value) {
      state[key] = value;
      return value;
    }

    function patch(partial) {
      Object.assign(state, partial || {});
      return state;
    }

    function snapshot() {
      return { ...state };
    }

    return { state, get, set, patch, snapshot };
  }

  globalScope.AppState = {
    ...(globalScope.AppState || {}),
    createStore,
  };
})(window);

