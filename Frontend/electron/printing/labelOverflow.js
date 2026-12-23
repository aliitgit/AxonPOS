// This function also runs in the isolated Chromium print document.
export function labelOverflows(doc) {
  const article = doc.querySelector('article');
  const style = (el) => doc.defaultView.getComputedStyle(el);
  const rows = Array.from(article.children);
  const used =
    rows.reduce((sum, row) => sum + parseFloat(style(row).height) + parseFloat(style(row).marginTop), 0) +
    (rows.length - 1) * parseFloat(style(article).rowGap);
  return (
    used > parseFloat(style(article).height) + 0.1 ||
    Array.from(article.querySelectorAll('span')).some(
      (s) => s.scrollHeight > s.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1,
    )
  );
}
