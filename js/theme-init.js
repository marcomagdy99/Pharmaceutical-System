(function () {
  try {
    var theme = localStorage.getItem('pharmaTheme') || 'light';
    document.documentElement.setAttribute('data-theme', theme);
  } catch (e) {}
})();
