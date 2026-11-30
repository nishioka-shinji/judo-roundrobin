import { createFeedback } from "./feedback-ui";
import { $, initPage } from "./ui";

initPage();

const app = $("app");

const fb = createFeedback({ app, render: () => render() });

const render = (): void => {
  fb.unmount();
  app.innerHTML = fb.view();
  fb.mount();
};

const canGoBack = (): boolean => (window as { navigation?: { canGoBack?: boolean } }).navigation?.canGoBack === true;

app.addEventListener("input", (e) => fb.onInput(e.target as HTMLInputElement));

app.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest("a[data-act=back]")) {
    if (canGoBack() && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      history.back();
    }
    return;
  }
  const b = t.closest<HTMLButtonElement>("button");
  if (b) fb.onClick(b.dataset);
});

render();
