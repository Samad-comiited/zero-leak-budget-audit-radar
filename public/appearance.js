(() => {
  const options = [...document.querySelectorAll('.finish-picker input')];
  const storageKey = 'zero-leak-finish';

  function applyFinish(finish) {
    document.documentElement.dataset.finish = finish;
    for (const option of options) {
      option.checked = option.value === finish;
    }
  }

  try {
    const saved = localStorage.getItem(storageKey);
    if (options.some((option) => option.value === saved)) applyFinish(saved);
  } catch {
    // The picker still works when browser storage is unavailable.
  }

  for (const option of options) {
    option.addEventListener('change', () => {
      if (!option.checked) return;
      applyFinish(option.value);
      try {
        localStorage.setItem(storageKey, option.value);
      } catch {
        // Keep the selected finish for this visit.
      }
    });
  }
})();
