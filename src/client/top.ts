import { createFeedback } from "./feedback-ui";
import { LEAGUE_PATH, TEAM_PATH, legacyLeagueUrl } from "./route";
import { $, LOCAL_NOTE, initPage } from "./ui";

const moveLegacy = (): boolean => {
  const to = legacyLeagueUrl(location.hash);
  if (!to) return false;
  location.replace(to);
  return true;
};

if (!moveLegacy()) {
  initPage();

  const app = $("app");

  const vTop = (): string => `<h1>柔道試合アプリ</h1><p class="lead mb8">試合の形式を選んでください。</p>
<nav class="menu" aria-label="試合の形式">
<a class="btn menu-item" href="${LEAGUE_PATH}"><span class="mt">個人総当たり戦</span><span class="md">全員が1回ずつ対戦し、総当たり表で勝敗と順位を記録します。</span></a>
<a class="btn menu-item" href="${TEAM_PATH}"><span class="mt">団体戦</span><span class="md">赤と白のチームに分かれ、3対3・5対5・7対7 の試合表に勝敗を記録します。</span></a>
</nav>
<p class="note warn">${LOCAL_NOTE}</p>`;

  const fb = createFeedback({ app, render: () => render() });

  const render = (): void => {
    const feedback = location.hash === "#feedback";
    fb.unmount();
    app.innerHTML = feedback ? fb.view() : vTop();
    if (feedback) fb.mount();
  };

  app.addEventListener("input", (e) => fb.onInput(e.target as HTMLInputElement));

  app.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (b) fb.onClick(b.dataset);
  });

  addEventListener("hashchange", () => {
    if (moveLegacy()) return;
    if (location.hash === "#feedback") fb.resetSent();
    render();
    scrollTo(0, 0);
  });

  render();
}
