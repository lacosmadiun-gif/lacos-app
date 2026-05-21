(function attachContracts(globalScope) {
  const REQUIRED_GLOBAL_APIS = [
    'AppCore.createApiClient',
    'AppTimeline.fetchTimelineOrders',
    'AppTimeline.filterTimelineOrders',
    'AppTimelineRender.renderTabs',
    'AppTimelineRender.renderList',
    'AppOrders.getOrderModalFlags',
    'AppOrderRender.renderSummaryRows',
    'AppState.createStore',
  ];

  function hasPath(obj, path) {
    return path.split('.').reduce((acc, key) => (acc && key in acc ? acc[key] : undefined), obj) !== undefined;
  }

  function validateFrontendContracts(scope = globalScope) {
    const missing = REQUIRED_GLOBAL_APIS.filter((path) => !hasPath(scope, path));
    return { ok: missing.length === 0, missing };
  }

  globalScope.AppContracts = {
    ...(globalScope.AppContracts || {}),
    REQUIRED_GLOBAL_APIS,
    validateFrontendContracts,
  };
})(window);

