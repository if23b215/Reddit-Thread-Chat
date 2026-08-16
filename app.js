document.querySelectorAll("li").forEach((item) => {
  item.innerHTML = item.innerHTML.replace(/`([^`]+)`/g, "<code>$1</code>");
});
