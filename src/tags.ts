// 名前の横に出すタグ（グループで見える）。
// 開発者タグは UID で決まり、ほかの人は付けられない（ルールでも止める）。
// ★5 のタグはグミガチャで 0.3%、★6（世界で1人だけのタグ）は 0.05% の★6枠で出る。ほかにも ★1〜★4 のタグがグミガチャで出る（src/styles.ts の TAG_ITEMS）。古参は 2026-11-28 にアカウントがあった人に配った（grants、ルールで守る）。
// ach があるタグは、その実績の報酬（実績を受け取ったら使える）。

import { isDeveloper } from './cloud/model';

export interface TagDef {
  id: string;
  name: string;
  /** 見た目（CSS の tag-○○） */
  look: string;
  /** 実績の報酬のタグなら、その実績の id（src/achievements.ts） */
  ach?: string;
  /** 後ろに自分で文字を足せるタグなら、足せる文字数（保存は 'id~文字'） */
  custom?: number;
  /** 足す文字を後ろではなく、名前の途中（この文字数のところ）に入れる（「しがない〇〇徒」なら 4。2026-12-08） */
  customAt?: number;
  /** みんなのイベントの段階の報酬なら、その台帳のキー（'e:c1s1:2000'） */
  tier?: string;
  /** シーズンのランキングの報酬（台帳に T:<シーズン> があれば持っている） */
  rank?: boolean;
  /** 世界で1人だけ（★6。ガチャで最初に引いた人のもの。unique/{id} に持ち主。src/unique.ts） */
  unique?: boolean;
}

export const TAGS: TagDef[] = [
  { id: 'dev', name: '開発者', look: 'dev' },
  // K（★5）は 2026-12-07 にガチャから外した（ユーザーの指示）。持っている人はそのまま使える
  { id: 'gouun', name: 'K', look: 'gold' },
  // ★5（グミガチャ 0.3%、2026-11-30）：四字熟語。暗い地に色の光が流れ、前に ✦
  { id: 'ur-keisetsu', name: '蛍雪之功', look: 'ur-firefly' },
  { id: 'ur-ihen', name: '韋編三絶', look: 'ur-scroll' },
  { id: 'ur-meikyo', name: '明鏡止水', look: 'ur-mirror' },
  { id: 'ur-shinra', name: '森羅万象', look: 'ur-cosmos' },
  { id: 'ur-shoshi', name: '初志貫徹', look: 'ur-crimson' },
  { id: 'ur-taiki', name: '大器晩成', look: 'ur-amber' },
  { id: 'ur-sessa', name: '切磋琢磨', look: 'ur-jade' },
  { id: 'ur-ichii', name: '一意専心', look: 'ur-indigo' },
  { id: 'ur-kendo', name: '捲土重来', look: 'ur-storm' },
  { id: 'ur-kenkon', name: '乾坤一擲', look: 'ur-yinyang' },
  { id: 'kosan', name: '古参', look: 'silver' },
  // 世界で1人だけのタグ（★6、2026-12-07、ユーザーの指示。早い者勝ち。名前は「英字3文字:ギリシャ文字」の仮）
  { id: 'one-alpha', name: 'ACE:α', look: 'one-alpha', unique: true },
  { id: 'one-beta', name: 'MAX:β', look: 'one-beta', unique: true },
  { id: 'one-gamma', name: 'ZEN:γ', look: 'one-gamma', unique: true },
  { id: 'one-delta', name: 'NOX:Δ', look: 'one-delta', unique: true },
  { id: 'one-sigma', name: 'SOL:Σ', look: 'one-sigma', unique: true },
  { id: 'one-omega', name: 'END:Ω', look: 'one-omega', unique: true },
  // 2026-12-08（ユーザーの応募。ユーザーの指示で ★6 の世界で1人だけに）
  { id: 'one-owe', name: 'owe:おうぇ', look: 'one-owe', unique: true },
  // みんなのイベントの報酬（シーズンの段階。src/seasons.ts）
  { id: 'c1s1', name: 'C1S1', look: 'c1s1', tier: 'e:c1s1:2000' },
  // シーズンが終わったときの勉強時間ランキング上位5人（2026-12-01、ユーザーの指示。src/cloud/events.ts の checkTopRanker）
  { id: 'topranker', name: 'トップランカー', look: 'topranker', rank: true },
  // フェスの陣営（参加すると付けられる）と優勝（src/fes.ts。2026-12 の期末フェス）
  { id: 'fes-kotsu', name: 'コツコツ派', look: 'fes-kotsu', tier: 'f:kimatsu2612:kotsu' },
  { id: 'fes-oikomi', name: '追い込み派', look: 'fes-oikomi', tier: 'f:kimatsu2612:oikomi' },
  { id: 'fes-win2612', name: '期末フェス優勝', look: 'fes-win', tier: 'F:kimatsu2612:win' },
  // 実績の報酬
  { id: 'doryoku', name: '努力家', look: 'bronze', ach: 'total100' },
  { id: 'kyudo', name: '求道者', look: 'sapphire', ach: 'total500' },
  { id: 'kenja', name: '千時間の賢者', look: 'sage', ach: 'total1000' },
  { id: 'mosa', name: '猛者', look: 'ember', ach: 'day10' },
  { id: 'keizoku', name: '継続の鬼', look: 'ruby', ach: 'streak30' },
  { id: 'tetsujin', name: '鉄人', look: 'steel', ach: 'streak100' },
  { id: 'kaikin', name: '一年皆勤', look: 'jade', ach: 'days365' },
  { id: 'gumichu', name: 'グミ中毒', look: 'candy', ach: 'gacha100' },
  { id: 'shushu', name: '収集家', look: 'prism', ach: 'ownAll' },
  { id: 'niji', name: '虹の使い', look: 'rainbow', ach: 'secret' },
  // グミガチャで出るタグ（N：1色、R：2色、SR：光る、SSR：動く）
  { id: 'asagata', name: '東進勢', look: 'n-sky' },
  { id: 'yorugata', name: '駿台勢', look: 'n-night' },
  { id: 'kotsukotsu', name: '塾とかいらねえから', look: 'n-mint' },
  { id: 'mypace', name: '河合勢', look: 'n-lemon' },
  { id: 'nemui', name: 'マインクラフト', look: 'n-lilac' },
  { id: 'jukensei', name: 'NPC', look: 'n-peach' },
  { id: 'fukushu', name: '後期千葉医', look: 'n-leaf' },
  { id: 'ichiyazuke', name: '胸を張って言え', look: 'n-ash' },
  { id: 'shuchu', name: '実力不足', look: 'r-focus' },
  { id: 'ankio', name: '一流', look: 'r-memo' },
  { id: 'keisan', name: '阪大', look: 'r-calc' },
  { id: 'hayaoki', name: '受けたら受かる', look: 'r-dawn', custom: 10 },
  // 2026-12-08（ユーザーの指示）：「しがない〇〇徒」。受けたら受かると同じく自由入力（こちらは途中に入る）。★2
  { id: 'to', name: 'しがない徒', look: 'r-to', custom: 10, customAt: 4 },
  { id: 'cafeben', name: '傍若無人', look: 'r-cafe' },
  { id: 'toshokan', name: 'なっぴ', look: 'r-pink' },
  { id: 'tensai', name: 'しゃばい', look: 'sr-genius' },
  { id: 'fukutsu', name: '不屈', look: 'sr-iron' },
  { id: 'zone', name: 'これを読んでいる人はいるのでしょうか？', look: 'sr-zone' },
  { id: 'shinya', name: 'ぎんぎん', look: 'sr-midnight' },
  { id: 'kami', name: '無限♾️', look: 'ssr-divine' },
  { id: 'kakusei', name: '覚醒', look: 'ssr-awaken' },
  { id: 'sakurasaku', name: 'やりすぎ', look: 'ssr-sakura' },
  // 2026-11-28 に足したガチャのタグ
  { id: 'rikei', name: 'ゴーーーーール！！', look: 'n-blue' },
  { id: 'bunkei', name: 'ゲイ', look: 'n-rose' },
  { id: 'sugakusuki', name: 'かわちぃ', look: 'n-cyan' },
  { id: 'eigosuki', name: 'メロい', look: 'n-coral' },
  { id: 'tangocho', name: 'え？', look: 'n-sand' },
  { id: 'akasheet', name: '(´・ω・｀)', look: 'n-red' },
  { id: 'moshimae', name: 'バリスティック', look: 'n-orange' },
  { id: 'neochi', name: '寝落ち', look: 'n-dusk' },
  { id: 'asakatsu', name: '朝活', look: 'n-sun' },
  { id: 'jishushitsu', name: 'ボット', look: 'n-slate' },
  { id: 'notoma', name: '部活引退', look: 'n-paper' },
  { id: 'kyukeichu', name: 'は？', look: 'n-matcha' },
  { id: 'kakomon', name: 'モジュロ虎杖', look: 'r-hunter' },
  { id: 'kyotest', name: 'バモス', look: 'r-kyote' },
  { id: 'shukudai', name: 'セロガキ', look: 'r-killer' },
  { id: 'tokkun', name: 'ドパガキ', look: 'r-tokkun' },
  { id: 'drill', name: 'ずぶ濡れ', look: 'r-drill' },
  { id: 'marker', name: '公式アカウント', look: 'r-marker' },
  { id: 'kioku', name: 'の座りょう', look: 'r-memory' },
  { id: 'yofukashi', name: '夜ふかし勉', look: 'r-owl' },
  { id: 'bunbogu', name: 'ちゃらんぽらん', look: 'r-stationery' },
  { id: 'koshiki', name: '善し澤', look: 'sr-formula' },
  { id: 'hirameki', name: 'いかせて', look: 'sr-idea' },
  { id: 'gyakuten', name: 'BPM125', look: 'sr-comeback' },
  { id: 'shishi', name: '理Ⅲ', look: 'sr-lion' },
  { id: 'hoshiyomi', name: '”青純”', look: 'sr-stars' },
  { id: 'honban', name: '京医的脅威', look: 'sr-clutch' },
  { id: 'daiichi', name: 'どう見たって儚いだろ', look: 'ssr-dream' },
  { id: 'tenka', name: '本質厨', look: 'ssr-tenka' },
  { id: 'mugen', name: '鉄緑勢', look: 'ssr-infinite' },
  // 2026-12-01 に足したガチャのタグ（名前はユーザー、レア度は Claude が決めた）
  { id: 'tamtam', name: 'タムタム', look: 'r-tamtam' },
  { id: 'schumpeter', name: 'シュンペーター', look: 'sr-schumpeter' },
  // 2026-12-08（ユーザーの指示。レア度は任せる）：★1 re・李、★2 体育会系、★3 二重人格、★4 ジーニアス・全国5位
  { id: 're', name: 're', look: 'n-re' },
  { id: 'ri', name: '李', look: 'n-ri' },
  { id: 'taiikukai', name: '体育会系', look: 'r-taiiku' },
  { id: 'nijuu', name: '二重人格', look: 'sr-nijuu' },
  { id: 'jiinius', name: 'ジーニアス', look: 'ssr-jiinius' },
  { id: 'zenkoku5', name: '全国5位', look: 'ssr-zenkoku5' },
  // 期間限定ガチャのタグ（チャプター1 シーズン1「虚空劫灰のプラーナ」）
  { id: 'kaijin', name: 'チル', look: 'lim-ash' },
  { id: 'kokuu', name: '女体化マルフォイ', look: 'lim-void' },
  { id: 'prana', name: '別班', look: 'lim-prana' },
  // 12月のピックアップ
  { id: 'yukidaruma', name: '死してなお', look: 'pu-snowman' },
  { id: 'kotatsu', name: '渇望', look: 'pu-kotatsu' },
  { id: 'whitexmas', name: '解き放て', look: 'pu-white' },
  { id: 'kuribocchi', name: '夏を満喫', look: 'pu-xmas' },
  { id: 'kiseki', name: '道連れだ', look: 'pu-kiseki' },
];

/** その実績の報酬のタグ */
export const achTag = (achId: string): TagDef | undefined => TAGS.find((x) => x.ach === achId);

/** 'hayaoki~東京科学大' → ['hayaoki', '東京科学大'] */
export function splitTag(v: string | undefined): [string | undefined, string] {
  if (!v) return [v, ''];
  const i = v.indexOf('~');
  return i < 0 ? [v, ''] : [v.slice(0, i), v.slice(i + 1)];
}

/** 足す文字をきれいにする（記号の ~ <> と前後の空白を取り、決まった文字数まで） */
export function cleanSuffix(text: string, max: number): string {
  return [...text.replace(/[~|<>&"'\n\r]/g, '').trim()].slice(0, max).join('');
}

/** 保存する値（足す文字がなければ id だけ） */
export const tagValue = (id: string, text: string): string => {
  const def = TAGS.find((x) => x.id === id);
  const t = def?.custom ? cleanSuffix(text, def.custom) : '';
  return t ? `${id}~${t}` : id;
};

/** 文字を足すところ（「しがない〇〇徒」の〇〇／後ろ） */
export const customSide = (def: TagDef): string =>
  def.customAt === undefined ? '後ろ' : `「${[...def.name].slice(0, def.customAt).join('')}〇〇${[...def.name].slice(def.customAt).join('')}」の〇〇`;

/** 後ろ（前）に足す文字を聞く（キャンセルなら null）。返すのは保存する値 */
export async function askTagText(id: string, current: string): Promise<string | null> {
  const def = TAGS.find((x) => x.id === id);
  if (!def?.custom) return id;
  const { pickText } = await import('./ui/sheet');
  const t = await pickText(
    def.customAt === undefined
      ? `「${def.name}」の後ろ（${def.custom}文字まで・なくてもいい）`
      : `${customSide(def)}（${def.custom}文字まで・なくてもいい）`,
    current,
    def.customAt === undefined ? '例：東京科学大' : '例：数学',
    def.custom,
    true,
  );
  return t === null ? null : tagValue(id, t);
}

/** タグの定義（自分で文字を足したものは、名前にその文字が入る） */
export function tagById(v: string | undefined): TagDef | undefined {
  const [id, text] = splitTag(v);
  const def = TAGS.find((x) => x.id === id);
  if (!def || !def.custom || !text) return def;
  const t = cleanSuffix(text, def.custom);
  if (!t) return def;
  if (def.customAt === undefined) return { ...def, name: def.name + t };
  const ch = [...def.name];
  return { ...def, name: ch.slice(0, def.customAt).join('') + t + ch.slice(def.customAt).join('') };
}

// ---- タグは3つまで（2026-11-29、ユーザーの希望）----
// 保存は1つの文字列に '|' でつなぐ：'dev|hayaoki~東京科学大|meroi'。なしは 'none'。

export const TAG_MAX = 3;

/** 付けているタグ（保存の値）を分ける */
export const tagParts = (v: string | undefined): string[] =>
  !v || v === 'none' ? [] : v.split('|').filter(Boolean).slice(0, TAG_MAX);

/** タグの並びを保存の値にする（なければ 'none'） */
export const joinTags = (parts: string[]): string => (parts.length ? parts.slice(0, TAG_MAX).join('|') : 'none');

/** そのタグ（id）を付けているか */
export const hasTag = (v: string | undefined, id: string): boolean => tagParts(v).some((p) => splitTag(p)[0] === id);

/**
 * その人の名前の横に出すタグ（3つまで）。tag は本人が選んだもの（'none' なら出さない）。
 * 決めていなければ、開発者だけ開発者タグを出す。開発者タグは本人以外には出さない。
 */
export function shownTags(uid: string, tag: string | undefined): TagDef[] {
  if (tag === undefined) return isDeveloper(uid) ? [TAGS[0]] : [];
  const out: TagDef[] = [];
  for (const p of tagParts(tag)) {
    const def = p === 'dev' ? (isDeveloper(uid) ? TAGS[0] : undefined) : tagById(p);
    if (def && !out.some((x) => x.id === def.id)) out.push(def);
  }
  return out;
}

/** 1つめのタグ（前のつくりとの互換） */
export const shownTag = (uid: string, tag: string | undefined): TagDef | null => shownTags(uid, tag)[0] ?? null;

const escTag = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** 世界で1人だけのタグは「ACE」「:」「α」に分けて、それぞれ見た目を変える */
export const tagHtml = (t: TagDef): string => {
  if (t.unique) {
    const [a, b = ''] = t.name.split(':');
    return `<span class="tag tag-one tag-${t.look}"><b>${escTag(a)}</b><i>:</i><em>${escTag(b)}</em></span>`;
  }
  return `<span class="tag tag-${t.look}">${escTag(t.name)}</span>`;
};
/** 世界で1人だけのタグの id */
export const UNIQUE_TAGS = (): string[] => TAGS.filter((t) => t.unique).map((t) => t.id);
/** 名前の横に並べるタグ（入りきらないときは src/ui/tagslide.ts が左右にゆっくり動かす） */
export const tagsHtml = (uid: string, tag: string | undefined): string => {
  const list = shownTags(uid, tag);
  return list.length ? `<span class="tags"><span class="tags-in">${list.map(tagHtml).join('')}</span></span>` : '';
};
