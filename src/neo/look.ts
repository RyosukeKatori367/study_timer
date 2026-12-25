// 新デザインの見た目（CSS）。別のファイルにせず、文字として新デザインの中に入れて、出すときに <style> にする。
// ファイルが1つなので「中身は読めたのに見た目だけ読めない」ことが起きない（src/design.ts）

import cardSwap from './rb/CardSwap.css?inline';
import carousel from './rb/Carousel.css?inline';
import flowingMenu from './rb/FlowingMenu.css?inline';
import lineSidebar from './rb/LineSidebar.css?inline';
import neo from './neo.css?inline';

const ID = 'neo-look';

/** 見た目を入れる（1回だけ。neo.css は React Bits の部品の見た目を上書きするので、いちばん後ろ） */
export function addLook(): void {
  if (document.getElementById(ID)) return;
  const s = document.createElement('style');
  s.id = ID;
  s.textContent = [lineSidebar, carousel, flowingMenu, cardSwap, neo].join('\n');
  document.head.append(s);
}
