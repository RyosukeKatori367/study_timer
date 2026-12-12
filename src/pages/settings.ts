// 設定画面。ジャンルごとのカードに分けて並べる。
// 行の種類は3つ: オン／オフのスイッチ、選ぶもの（右に今の値、タップでシート）、操作（書き出しなど）。

import { haptic, hapticWay, setHapticWay, type HapticWay } from '../ui/haptic';
import { nth, unitFor } from '../units';
import {
  activeMaterials,
  clearSessions,
  exportBackup,
  getSessions,
  importBackup,
  nextLapNumber,
  saveSettings,
  settings,
  type Settings,
} from '../store';
import { MATERIAL_CHANGE, MATERIAL_VIEWS, materialThumb, openMaterialEdit } from './material';
import { HOUR, MIN, fmtHM, fmtTimeOfDay, type DurationStyle } from '../time';
import { $, esc, html, setText } from '../ui/dom';
import { pickDrums, pickOption } from '../ui/sheet';
import { toast } from '../ui/toast';
import { disableTilt, enableTilt } from '../tilt';
import { RUNCFG_EMBED_SHOW, initRunCfgPage } from './runcfg';
import { onSwipe } from '../ui/swipetabs';
import { ui } from '../sfx';

type ToggleKey = 'overrun' | 'finishHold' | 'lapAdvance' | 'keepAwake' | 'tilt' | 'sound' | 'lapSound' | 'sfx' | 'leaveTrack' | 'bgAnim' | 'presence' | 'lightRun' | 'gachaFx' | 'gifAuto';

interface ToggleRow {
  kind: 'toggle';
  key: ToggleKey;
  label: string;
  note?: string;
}

interface ChoiceRow {
  kind: 'choice';
  id: string;
  label: string;
  note?: string;
  /** 右に出す今の値 */
  value: () => string;
  /** タップしたとき。値が変わったら true */
  pick: () => Promise<boolean>;
}

interface ActionRow {
  kind: 'action';
  id: 'export' | 'import' | 'clear';
  label: string;
  danger?: boolean;
}

type Row = ToggleRow | ChoiceRow | ActionRow;

/** 上のアイコンのタブ（2026-12-07、ユーザーの希望。フォートナイトの設定のように） */
type TabId = 'run' | 'runcfg' | 'mat' | 'stats' | 'look' | 'sound' | 'data' | 'account';

interface Group {
  tab: TabId;
  title: string;
  /** 見出しのアイコン（24x24 の線のパス） */
  icon: string;
  rows: Row[];
  /** 中身をあとから作るグループ（教材の一覧） */
  dynamic?: 'materials' | 'haptic';
}

/** 選択肢から選んで設定に入れる。値が変わったら true */
async function choose<K extends keyof Settings>(
  title: string,
  key: K,
  options: { label: string; value: Settings[K] }[],
): Promise<boolean> {
  const i = await pickOption(
    title,
    options.map((o) => o.label),
    options.findIndex((o) => o.value === settings[key]),
  );
  if (i === null || options[i].value === settings[key]) return false;
  saveSettings({ [key]: options[i].value } as Partial<Settings>);
  return true;
}

const ESTIMATE = [
  { label: '1つあたりの平均', value: 'average' as const },
  { label: 'タイマーの設定時間', value: 'timer' as const },
];
const STYLES = [
  { label: '1時間38分', value: 'hm' as DurationStyle },
  { label: '98分', value: 'm' as DurationStyle },
];
const LOOKS = [
  { label: 'ダーク', value: 'dark' as const },
  { label: 'ライト', value: 'light' as const },
  { label: '端末に合わせる', value: 'auto' as const },
];
const WEEK = [
  { label: '月曜', value: 1 as const },
  { label: '日曜', value: 0 as const },
];
const BOUNDARY = [0, 1, 2, 3, 4, 5, 6].map((h) => ({ label: `${h}:00`, value: h * 60 }));

const GROUPS: Group[] = [
  {
    tab: 'run',
    title: '計測',
    icon: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9.5 2.5h5"/>',
    // finish の長押し・画面をつけたまま・横向きは「計測画面」のタブに（2026-12-07、同じものが2か所に出ないように）
    rows: [
      { kind: 'toggle', key: 'overrun', label: 'カウントダウンで0を過ぎても数える' },
      {
        kind: 'toggle',
        key: 'leaveTrack',
        label: '離脱を記録する',
        note: '計測中にほかのアプリへ移ったり画面を消したりして、30秒以上離れたら回数と時間を記録します。計測は止まりません',
      },
    ],
  },
  {
    tab: 'run',
    title: '番号（next）',
    icon: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    rows: [
      {
        kind: 'toggle',
        key: 'lapAdvance',
        label: 'finish後は次の番号から始める',
        note: 'オフにすると、途中だった番号から始めます（235問目の途中で終えたら、次も235問目から）'
      },
      {
        kind: 'choice',
        id: 'estimate',
        label: '残り時間の目安',
        note: '終了条件が「問題数」「何問目まで」のとき、タイマーで何を元に見積もるか。ストップウォッチはいつも1つあたりの平均です',
        value: () => ESTIMATE.find((o) => o.value === settings.lapEstimate)!.label,
        pick: () => choose('残り時間の目安（タイマー）', 'lapEstimate', ESTIMATE),
      },
    ],
  },
  {
    tab: 'mat',
    title: '教材',
    icon: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM13 4h5.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H13z"/>',
    rows: [],
    dynamic: 'materials',
  },
  {
    tab: 'stats',
    title: '統計',
    icon: '<path d="M6 20v-5M12 20V9M18 20V4"/>',
    rows: [
      {
        kind: 'choice',
        id: 'goal',
        label: '1日の目標',
        value: () => (settings.dailyGoalMs > 0 ? fmtHM(settings.dailyGoalMs) : 'なし'),
        pick: async () => {
          const r = await pickDrums('1日の目標（0時間00分で目標なし）', [
            { min: 0, max: 16, value: Math.floor(settings.dailyGoalMs / HOUR), unit: '時間' },
            { min: 0, max: 59, value: Math.floor((settings.dailyGoalMs % HOUR) / MIN), unit: '分', pad: true },
          ]);
          if (!r) return false;
          saveSettings({ dailyGoalMs: r[0] * HOUR + r[1] * MIN });
          return true;
        },
      },
      {
        kind: 'choice',
        id: 'boundary',
        label: '1日の区切り',
        note: '4:00 にすると、深夜0時〜4時の勉強を前の日に数えます',
        value: () => fmtTimeOfDay(settings.dayBoundaryMin),
        pick: () => choose('1日の区切り', 'dayBoundaryMin', BOUNDARY),
      },
      {
        kind: 'choice',
        id: 'week',
        label: '週の始まり',
        value: () => WEEK.find((o) => o.value === settings.weekStartsOn)!.label,
        pick: () => choose('週の始まり', 'weekStartsOn', WEEK),
      },
    ],
  },
  {
    tab: 'look',
    title: '表示',
    icon: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>',
    rows: [
      {
        kind: 'choice',
        id: 'look',
        label: '外観',
        note: 'ライトにすると白っぽい画面になります。「端末に合わせる」は iPhone のダークモードの設定に合わせます',
        value: () => LOOKS.find((o) => o.value === (settings.appearance ?? 'dark'))!.label,
        pick: () => choose('外観', 'appearance', LOOKS),
      },
      { kind: 'toggle', key: 'lightRun', label: 'ライトのとき、計測中の画面もライトにする' },
      {
        kind: 'choice',
        id: 'style',
        label: '時間の表示',
        note: '98分を「1時間38分」と「98分」のどちらで出すか。アプリ全体に効きます',
        value: () => STYLES.find((o) => o.value === settings.durationStyle)!.label,
        pick: () => choose('時間の表示', 'durationStyle', STYLES),
      },
      { kind: 'toggle', key: 'bgAnim', label: '背景のアニメーション（SR以上のテーマなど）' },
      { kind: 'toggle', key: 'gachaFx', label: 'ガチャの動画と演出（オフにするとすぐ結果）' },
      { kind: 'toggle', key: 'gifAuto', label: 'タイムラインの GIF を自動で再生', note: 'オフにすると、押して大きくしたときだけ動きます' },
    ],
  },
  {
    tab: 'sound',
    title: '音',
    icon: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
    rows: [
      { kind: 'toggle', key: 'sound', label: '終了・切り替えで音を鳴らす' },
      { kind: 'toggle', key: 'lapSound', label: 'lap を押したときに音を鳴らす' },
      { kind: 'toggle', key: 'sfx', label: '効果音（ボタン・ガチャ・演出）' },
    ],
  },
  {
    // 振動のやり方（2026-12-13。前はラボにあったが、ホーム画面のアプリと Safari は保存場所が別で、アプリに届かなかった）
    tab: 'sound',
    title: '振動',
    icon: '<rect x="8" y="3.5" width="8" height="17" rx="2"/><path d="M4.5 8v8M19.5 8v8"/>',
    rows: [],
    dynamic: 'haptic',
  },
  {
    tab: 'data',
    title: 'データ',
    icon: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
    rows: [
      { kind: 'action', id: 'export', label: '記録を書き出す' },
      { kind: 'action', id: 'import', label: '記録を読み込む' },
      { kind: 'action', id: 'clear', label: '記録をすべて消す', danger: true },
    ],
  },
];

function rowHtml(row: Row): string {
  const note = 'note' in row && row.note ? `<div class="row-note">${esc(row.note)}</div>` : '';
  switch (row.kind) {
    case 'toggle':
      return `
        <button type="button" class="row" role="switch" data-toggle="${row.key}">
          <span class="row-label">${esc(row.label)}</span><span class="switch" aria-hidden="true"></span>
        </button>${note}`;
    case 'choice':
      return `
        <button type="button" class="row" data-choice="${row.id}">
          <span class="row-label">${esc(row.label)}</span>
          <span class="row-value"><span class="v"></span><span class="chevron" aria-hidden="true">›</span></span>
        </button>${note}`;
    case 'action':
      return `
        <button type="button" class="row${row.danger ? ' danger' : ''}" data-action="${row.id}">
          <span class="row-label">${esc(row.label)}</span>
          ${row.danger ? '' : '<span class="chevron" aria-hidden="true">›</span>'}
        </button>`;
  }
}

/** 記録を JSON ファイルとして渡す。iPhone では共有シート、それ以外はダウンロード。 */
async function exportFile(): Promise<void> {
  const name = `gumiben-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([exportBackup()], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch {
      // 共有をキャンセルしただけなら何もしない
    }
    return;
  }
  const url = URL.createObjectURL(file);
  const a = html<HTMLAnchorElement>(`<a download="${name}"></a>`);
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const TABS: { id: TabId; title: string; icon: string }[] = [
  { id: 'run', title: '計測', icon: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9.5 2.5h5"/>' },
  { id: 'runcfg', title: '計測画面', icon: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>' },
  {
    id: 'mat',
    title: '教材',
    icon: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM13 4h5.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H13z"/>',
  },
  { id: 'stats', title: '統計', icon: '<path d="M6 20v-5M12 20V9M18 20V4"/>' },
  { id: 'look', title: '表示', icon: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8.5 21h7M12 17v4"/>' },
  {
    id: 'sound',
    title: '音',
    icon: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  },
  {
    id: 'data',
    title: 'データ',
    icon: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
  },
  // 中身は group/settings-account.ts が入れる（ログイン・バックアップ・オンライン表示など）
  { id: 'account', title: 'アカウント', icon: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-4 3.8-6 7.5-6s6.7 2 7.5 6"/>' },
];
const tabSvg = (d: string, size = 22) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

/** 最後に開いていたタブ（設定を開き直したときもそのまま） */
let curTab: TabId = 'run';

export function initSettingsPage(view: HTMLElement, onDataChange: () => void): void {
  view.append(
    html(`<h1>設定</h1>`),
    html(`
      <div class="st-tabs" role="tablist" aria-label="設定の種類">${TABS.map(
        (t) => `<button type="button" role="tab" class="st-tab" data-st="${t.id}" aria-label="${esc(t.title)}" title="${esc(t.title)}">${tabSvg(t.icon)}</button>`,
      ).join('')}</div>`),
    html(`<h2 class="st-title"></h2>`),
  );
  for (const t of TABS) {
    const pane = html(`<div class="st-pane" data-pane="${t.id}" role="tabpanel"></div>`);
    if (t.id === 'runcfg') pane.append(html('<div class="st-runcfg"></div>'));
    const groups = GROUPS.filter((g) => g.tab === t.id);
    groups.forEach((g, i) =>
      pane.append(
        html(`
        <section class="group" aria-label="${esc(g.title)}">
          ${
            i > 0
              ? `<h2 class="group-head">${tabSvg(g.icon, 16)}${esc(g.title)}</h2>`
              : ''
          }
          <div class="group-card"${g.dynamic ? ` data-dynamic="${g.dynamic}"` : ''}>${g.rows.map(rowHtml).join('')}</div>
        </section>`),
      ),
    );
    if (t.id === 'data') pane.append(html(`<div class="settings-foot">記録はこの端末の中にだけ保存されます</div>`));
    view.append(pane);
  }
  view.append(html(`<input type="file" accept="application/json,.json" hidden>`));

  const selectTab = (id: TabId, sound = true) => {
    const changed = id !== curTab;
    curTab = id;
    view.querySelectorAll<HTMLElement>('[data-st]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.st === id)));
    view.querySelectorAll<HTMLElement>('[data-pane]').forEach((p) => (p.hidden = p.dataset.pane !== id));
    setText($('.st-title', view), TABS.find((t) => t.id === id)!.title);
    if (id === 'runcfg') document.dispatchEvent(new CustomEvent(RUNCFG_EMBED_SHOW));
    if (changed) {
      view.scrollTop = 0;
      if (sound) ui('tab');
    }
  };
  view.querySelectorAll<HTMLElement>('[data-st]').forEach((b) => {
    b.dataset.sfx = 'none';
    b.onclick = () => selectTab(b.dataset.st as TabId);
  });
  // 横にスワイプしてもとなりのタブへ
  onSwipe(view, (dir) => {
    const i = TABS.findIndex((t) => t.id === curTab);
    const next = TABS[i + dir];
    if (next) selectTab(next.id);
  });
  document.addEventListener('settings:show', () => selectTab(curTab, false));
  selectTab(curTab, false);

  const choices = GROUPS.flatMap((g) => g.rows).filter((r): r is ChoiceRow => r.kind === 'choice');
  const toggles = view.querySelectorAll<HTMLElement>('[data-toggle]');
  // 計測画面のタブの中身（計測画面の設定と同じもの。時計タブの右上から開くページと同じ）
  initRunCfgPage($('.st-runcfg', view), () => undefined, { embedded: true });

  const render = () => {
    toggles.forEach((b) => b.setAttribute('aria-checked', String(settings[b.dataset.toggle as ToggleKey])));
    for (const c of choices) setText($(`[data-choice="${c.id}"] .v`, view), c.value());
  };

  toggles.forEach((b) => {
    b.onclick = async () => {
      const key = b.dataset.toggle as ToggleKey;
      const on = !settings[key];
      if (key === 'tilt') {
        // 傾きセンサーは許可が要る。断られたらオフのままにする
        if (on && !(await enableTilt())) return toast('モーションセンサーを使えませんでした');
        if (!on) disableTilt();
      }
      saveSettings({ [key]: on });
      render();
    };
  });

  for (const c of choices) {
    $(`[data-choice="${c.id}"]`, view).onclick = async () => {
      if (!(await c.pick())) return;
      render();
      onDataChange(); // 時間の表示や統計の区切りは、ほかの画面にも効く
    };
  }

  const fileInput = $<HTMLInputElement>('input[type="file"]', view);
  $('[data-action="export"]', view).onclick = () => {
    if (getSessions().length === 0) return toast('まだ記録がありません');
    void exportFile();
  };
  $('[data-action="import"]', view).onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const added = importBackup(await file.text());
      toast(`${added}件の記録を読み込みました`);
      onDataChange();
    } catch (e) {
      toast(e instanceof Error && e.message.includes('グミ勉') ? e.message : 'ファイルを読み込めませんでした');
    }
  };
  $('[data-action="clear"]', view).onclick = () => {
    if (!confirm('これまでの記録をすべて消します。元に戻せません。よろしいですか？')) return;
    clearSessions();
    toast('記録を消しました');
    onDataChange();
  };

  // ---- 振動のやり方（押すとその場でふるえる。ふるえたほうを使う） ----
  const hapticCard = $('[data-dynamic="haptic"]', view);
  const renderHaptic = () => {
    const on = hapticWay();
    hapticCard.innerHTML = `${(['a', 'b'] as const)
      .map(
        (w) => `
      <button type="button" class="row" data-haptic="${w}">
        <span class="row-label">やり方${w.toUpperCase()}（押してためす）</span>
        <span class="row-value">${on === w ? '<span>使用中</span>' : ''}</span>
      </button>`,
      )
      .join('')}
      <div class="row-note">下のメニューでタブを切り替えたときの振動（iPhone）。押してふるえたほうを使います。どちらもふるえないときは、設定アプリの「サウンドと触覚」→「システムの触覚」がオンか確かめてください</div>`;
    hapticCard.querySelectorAll<HTMLElement>('[data-haptic]').forEach((b) => {
      b.onclick = () => {
        const w = b.dataset.haptic as HapticWay;
        haptic(w);
        setHapticWay(w);
        renderHaptic();
      };
    });
  };
  renderHaptic();

  // ---- 教材の一覧 ----
  const materialCard = $('[data-dynamic="materials"]', view);
  const renderMaterials = () => {
    const list = activeMaterials();
    materialCard.innerHTML = `
      <button type="button" class="row" data-material-view>
        <span class="row-label">並べ方</span>
        <span class="row-value"><span>${esc(MATERIAL_VIEWS.find((o) => o.value === (settings.materialView ?? 'list'))!.short)}</span><span class="chevron" aria-hidden="true">›</span></span>
      </button>
      <div class="row-note">教材を選ぶ・管理するページの並べ方。リストは種類ごとにたためます。タイルは上のチップで絞れます。フォルダは種類ごとにまとまります</div>
      ${list
        .map(
          (m) => `
        <button type="button" class="row" data-material="${m.id}">
          <span class="row-label" style="display:flex;align-items:center;gap:12px;min-width:0">${materialThumb(m.id, 30)}<span class="sns-name">${esc(m.name)}</span>${
            m.genre ? `<span class="row-genre">${esc(m.genre)}</span>` : ''
          }</span>
          <span class="row-value"><span>次は${nth(nextLapNumber(m.id), unitFor(m.id))}</span><span class="chevron" aria-hidden="true">›</span></span>
        </button>`,
        )
        .join('')}
      <button type="button" class="row add" data-material-add><span class="row-label">＋ 教材を追加</span></button>
      <div class="row-note">教材ごとに、次の番号・前回の範囲・前回平均を分けて記録します。数え方（問・講・ページなど）も教材ごとに選べます。タップで名前・ジャンル・画像・色・数え方・次の番号を変えられます。タイマーやストップウォッチの「教材」から切り替えます</div>`;

    materialCard.querySelectorAll<HTMLElement>('[data-material]').forEach((b) => {
      b.onclick = () => openMaterialEdit(b.dataset.material!);
    });
    $('[data-material-add]', materialCard).onclick = () => openMaterialEdit(null);
    $('[data-material-view]', materialCard).onclick = async () => {
      if (await choose('教材の並べ方', 'materialView', MATERIAL_VIEWS)) renderMaterials();
    };
  };
  document.addEventListener(MATERIAL_CHANGE, renderMaterials);
  // 計測が終わると「次は何番」が変わるので、設定を開くたびに作り直す
  document.addEventListener('settings:show', renderMaterials);
  renderMaterials();

  render();
}
