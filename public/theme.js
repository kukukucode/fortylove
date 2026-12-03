// Apply the saved theme before the browser paints the first page.
try {
  const preference = localStorage.getItem("fortylove.theme");
  if (preference === "light" || preference === "dark") {
    document.documentElement.dataset.theme = preference;
  }
} catch {
  // CSS follows the device setting when storage is unavailable.
}
