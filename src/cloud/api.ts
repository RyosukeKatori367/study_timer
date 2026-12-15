// 画面から使う、グループ機能とアカウントの操作をひとまとめにしたもの。
// 開発中は ?fake を付けて開くと、Firebase につながずに偽のデータで画面を確かめられる（公開版には入らない）。

import * as account from './account';
import * as board from './board';
import * as chat from './chat';
import * as events from './events';
import * as fes from './fes';
import * as inbox from './inbox';
import * as groups from './groups';
import * as polls from './polls';
import { deleteAccount } from './index';
import * as posts from './posts';
import * as profile from './profile';
import * as rank from './rank';
import * as unique from './unique';
import { syncInfo, syncNow } from './sync';

const real = {
  user: account.cloudUser,
  startCloud: account.startCloud,
  signUp: account.signUp,
  signIn: account.signIn,
  signOut: account.signOut,
  sendReset: account.sendReset,
  changePassword: account.changePassword,
  deleteAccount,

  getProfile: profile.getProfile,
  cachedProfile: profile.cachedProfile,
  saveProfile: profile.saveProfile,
  savePostPrefs: profile.savePostPrefs,

  listGroups: groups.listGroups,
  getMembers: groups.getMembers,
  unreadCount: groups.unreadCount,
  watchGroup: groups.watchGroup,
  watchMembers: groups.watchMembers,
  createGroup: groups.createGroup,
  previewInvite: groups.previewInvite,
  joinGroup: groups.joinGroup,
  leaveGroup: groups.leaveGroup,
  removeMember: groups.removeMember,
  regenerateCode: groups.regenerateCode,
  editGroup: groups.editGroup,

  createPost: posts.createPost,
  watchTimeline: posts.watchTimeline,
  watchPost: posts.watchPost,
  watchMemberPosts: posts.watchMemberPosts,
  setLike: posts.setLike,
  deletePost: posts.deletePost,
  getPostPhoto: posts.getPostPhoto,
  addReply: posts.addReply,
  watchReplies: posts.watchReplies,
  deleteReply: posts.deleteReply,

  watchNotes: board.watchNotes,
  watchNote: board.watchNote,
  putNote: board.putNote,
  editNote: board.editNote,
  likeNote: board.likeNote,
  deleteNote: board.deleteNote,
  addNoteReply: board.addNoteReply,
  watchNoteReplies: board.watchNoteReplies,
  deleteNoteReply: board.deleteNoteReply,

  sendMessage: chat.sendMessage,
  watchMessages: chat.watchMessages,
  deleteMessage: chat.deleteMessage,
  chatUnread: chat.chatUnread,

  eventTotal: events.eventTotal,
  publishEvent: events.publishEvent,
  eventRanking: events.eventRanking,

  watchInbox: inbox.watchInbox,
  clearInbox: inbox.clearInbox,

  joinFes: fes.joinFes,
  myFesEntry: fes.myFesEntry,
  publishFes: fes.publishFes,
  fesMembers: fes.fesMembers,
  watchBoard: fes.watchBoard,
  paintFes: fes.paintFes,
  fesSnapshots: fes.fesSnapshots,
  saveFesSnapshot: fes.saveFesSnapshot,
  getFesFinal: fes.getFesFinal,
  saveFesFinal: fes.saveFesFinal,

  rankDoc: rank.myRankDoc,
  rankBracket: rank.rankBracket,
  rankCount: rank.rankCount,
  rankEntrants: rank.rankEntrants,
  publishRank: rank.publishRank,

  listUnique: unique.listUnique,
  claimUnique: unique.claimUnique,

  pollResult: polls.pollResult,
  votePoll: polls.votePoll,

  syncInfo,
  syncNow,
};

export type Api = typeof real;

/** 画面はこれを通して使う（開発用の偽物に差し替えられるように） */
export let api: Api = real;

export function setApi(a: Api): void {
  api = a;
}
