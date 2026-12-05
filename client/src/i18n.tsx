import React, { createContext, useContext, useEffect, useState } from 'react';
import type { ErrorCode } from '@listen-together/shared';

export type Language = 'th' | 'en';

const LANG_KEY = 'lt_language';

const translations = {
  th: {
    appName: 'listentogether',
    tagline: 'ส่งเพลงต่อกันในรถคันเดียว เรียบ เงียบ และไม่ต้องมองจอนาน',
    nicknameLabel: 'ชื่อเล่นของคุณ',
    nicknamePlaceholder: 'เช่น พี่เบน, มิ้น, ต้น',
    createCardTitle: 'สร้างห้อง (เครื่องเล่นเพลง)',
    createCardDesc: 'ต่อ Bluetooth หรือลำโพงรถ แล้วให้ทุกคนในรถช่วยกันส่งเพลงมาต่อคิว',
    createRoomBtn: 'สร้างห้องเล่นเพลง',
    creatingRoom: 'กำลังสร้างห้อง...',
    joinCardTitle: 'เข้าร่วมห้อง',
    joinCardDesc: 'กรอกรหัสห้อง 6 หลัก หรือวางลิงก์ที่เพื่อนแชร์มา',
    roomCodeLabel: 'รหัสห้อง',
    roomCodePlaceholder: 'เช่น K7P4MX',
    joinRoomBtn: 'เข้าร่วมห้อง',
    joiningRoom: 'กำลังเข้าห้อง...',
    recentRoomLabel: 'ห้องล่าสุด',
    rejoinBtn: 'กลับเข้าห้อง',
    roomCodeRequired: 'กรุณากรอกรหัสห้อง 6 หลัก',
    roomNotFoundTitle: 'ไม่พบห้องนี้',
    roomNotFoundDesc: 'ห้องอาจหมดอายุแล้ว หรือรหัสห้องไม่ถูกต้อง',
    backHome: 'กลับหน้าแรก',
    connecting: 'กำลังเชื่อมต่อห้อง...',
    reconnectingBanner: 'สัญญาณขาดหาย กำลังเชื่อมต่อใหม่อัตโนมัติ...',
    hostOfflineBanner: 'เครื่องเล่นหลัก (Host) หลุดการเชื่อมต่อชั่วคราว',
    takeoverHostBtn: 'รับช่วงเป็นเครื่องเล่นแทน',
    roomHeaderInfo: 'ห้อง {code} · {count} คน',
    hostBadge: 'Host',
    guestBadge: 'Guest',
    openControlBadge: 'ทุกคนคุมได้',
    shareBtn: 'แชร์ / QR',
    carModeBtn: 'โหมดบนรถ',
    settingsBtn: 'ตั้งค่า',
    leaveRoom: 'ออกห้อง',
    nowPlaying: 'กำลังเล่น',
    nothingPlaying: 'ยังไม่มีเพลงในคิว',
    nothingPlayingHint: 'แตะ “เพิ่มเพลงเข้าคิว” ด้านล่างเพื่อเริ่มเปิดเพลงแรก',
    requestedBy: 'เพิ่มโดย',
    addedByLabel: 'เพิ่มโดย{name}',
    tapToUnlockAudio: 'แตะเพื่อเริ่มเล่นเสียงบนเครื่องนี้',
    tapToUnlockHint: 'แตะครั้งเดียวเพื่อปลดล็อกเสียง จากนั้นเพลงจะเล่นต่อเนื่องแม้พับจอ',
    loadingAudio: 'กำลังเตรียมเสียง...',
    readyForLockscreen: 'พร้อมเล่น',
    audioErrorTitle: 'โหลดเสียงเพลงนี้ไม่สำเร็จ',
    retryAudio: 'ลองใหม่',
    skipTrack: 'ข้ามเพลงนี้',
    play: 'เล่น',
    pause: 'หยุดชั่วคราว',
    restart: 'เริ่มเพลงใหม่',
    wakeLockOn: 'กันจอดับ: เปิด',
    wakeLockOff: 'กันจอดับ: ปิด',
    hostControlsNotice: 'Host คุมการเล่น',
    openControlActiveNotice: 'เปิดโหมดทุกคนคุมได้อยู่',
    addSongCta: 'เพิ่มเพลงเข้าคิว',
    addModalTitle: 'เพิ่มเพลงเข้าคิว',
    pasteUrlPlaceholder: 'พิมพ์ชื่อเพลง หรือวางลิงก์ YouTube...',
    pasteBtn: 'วาง',
    addBtn: 'เพิ่ม',
    searchActionBtn: 'ค้นหา',
    addingBtn: 'กำลังค้นหา...',
    searchResultsTitle: 'ผลการค้นหา YouTube',
    searchNoResults: 'ไม่พบเพลงที่ตรงกับคำค้นหา',
    closeSearch: 'ปิด',
    clipboardError: 'ไม่สามารถอ่านคลิปบอร์ดได้ กรุณาวางในช่องแทน',
    bothDetectedTitle: 'ลิงก์นี้มีทั้งเพลงและเพลย์ลิสต์',
    addSingleSong: 'เพิ่มเฉพาะเพลงนี้',
    importPlaylist: 'เพิ่มทั้งเพลย์ลิสต์ (สูงสุด 50)',
    mixPlaylistHint: 'ตรวจพบ Mix อัตโนมัติของ YouTube — เลือกรูปแบบที่ต้องการเพิ่ม',
    queueTab: 'คิวถัดไป',
    historyTab: 'ประวัติ',
    emptyQueue: 'คิวถัดไปยังว่างอยู่',
    emptyQueueHint: 'แตะปุ่ม “เพิ่มเพลงเข้าคิว” ด้านล่างเพื่อส่งเพลงเข้ามาเลย',
    emptyHistory: 'ยังไม่มีประวัติเพลงที่เล่นจบ',
    addAgain: 'เพิ่มซ้ำ',
    moveTop: 'เล่นถัดไป',
    moveUp: 'เลื่อนขึ้น',
    moveDown: 'เลื่อนลง',
    removeTrack: 'ลบออกจากคิว',
    shareTitle: 'ชวนเพื่อนส่งเพลงเข้าคิว',
    shareSubtitle: 'สแกน QR Code หรือแชร์รหัสห้อง (ต้องเข้าสู่ระบบก่อนเข้าห้อง)',
    copyLink: 'คัดลอกลิงก์ห้อง',
    copiedLink: 'คัดลอกลิงก์แล้ว',
    copyCode: 'คัดลอกรหัส',
    copiedCode: 'คัดลอกแล้ว',
    nativeShare: 'แชร์',
    settingsTitle: 'ตั้งค่าห้อง & สมาชิก',
    openControlTitle: 'ให้ทุกคนช่วยควบคุมเพลงและคิวได้',
    openControlDesc: 'เพื่อนทุกคนสามารถกดเล่น/หยุด ข้ามเพลง ลบ และเลื่อนลำดับคิวได้',
    updateNickname: 'บันทึก',
    nicknameSaved: 'อัปเดตชื่อเล่นแล้ว',
    membersTitle: 'สมาชิกในห้อง',
    makeHost: 'โอนสิทธิ์ Host',
    youLabel: 'คุณ',
    carModeTitle: 'โหมดบนรถ',
    exitCarMode: 'ออกโหมดบนรถ',
    dimScreen: 'หรี่จอ',
    tapAnywhereUndim: 'แตะตรงไหนก็ได้เพื่อสว่างขึ้น',
    upNext: 'ต่อจากนี้',
    noUpNext: 'ไม่มีเพลงรอคิว',
    addedOneSuccess: 'เพิ่มเข้าคิวแล้ว:',
    addedPlaylistSuccess: 'นำเข้าเพลย์ลิสต์แล้ว {added} เพลง',
    skippedDuplicatesSuffix: ' (ข้ามเพลงซ้ำ {skipped} เพลง)',
    hostPromotedToast: 'คุณได้รับสิทธิ์เป็นเครื่องเล่นหลัก (Host) แล้ว',
    error_ROOM_NOT_FOUND: 'ไม่พบห้องนี้ หรือห้องหมดอายุแล้ว',
    error_FORBIDDEN: 'เฉพาะ Host เท่านั้นที่ทำรายการนี้ได้',
    error_INVALID_URL: 'ลิงก์ไม่ถูกต้อง กรุณาวางลิงก์ YouTube หรือพิมพ์ชื่อเพลง',
    error_DUPLICATE_TRACK: 'เพลงนี้อยู่ในคิวหรือกำลังเล่นอยู่แล้ว',
    error_LIVESTREAM_NOT_SUPPORTED: 'ยังไม่รองรับไลฟ์สด (Livestream)',
    error_TRACK_TOO_LONG: 'คลิปนี้ยาวเกินกำหนด (สูงสุด 2 ชั่วโมง)',
    error_EXTRACTION_FAILED: 'ดึงข้อมูลจาก YouTube ไม่สำเร็จ กรุณาลองใหม่',
    error_PLAYLIST_EMPTY: 'ไม่พบเพลงที่เล่นได้ในเพลย์ลิสต์นี้',
    error_MEMBER_NOT_FOUND: 'ไม่พบสมาชิกในห้อง',
    error_AUTH_REQUIRED: 'กรุณาเข้าสู่ระบบก่อนใช้งาน',
    error_ACCESS_DENIED: 'บัญชีของคุณยังไม่ได้รับสิทธิ์หรือถูกระงับการใช้งาน',
    loginSubtitle: 'เข้าสู่ระบบเพื่อสร้างหรือเข้าร่วมห้องฟังเพลง',
    signInToJoinRoom: 'เข้าสู่ระบบเพื่อเข้าห้อง {code}',
    displayNameOptional: 'ชื่อเล่น (ไม่บังคับ)',
    statusPending: 'รออนุมัติสร้างห้อง',
    suspendedDesc: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ',
    profileLoadErrorTitle: 'โหลดข้อมูลบัญชีไม่สำเร็จ',
    profileLoadErrorDesc: 'กรุณาลองรีเฟรชสถานะอีกครั้ง หรือออกจากระบบแล้วเข้าสู่ระบบใหม่',
    authNotConfiguredTitle: 'ระบบยืนยันตัวยังไม่พร้อมใช้งาน',
    authNotConfiguredDesc: 'กรุณาตั้งค่า SUPABASE_URL และ SUPABASE_PUBLISHABLE_KEY บนเซิร์ฟเวอร์',
    accountLabel: 'บัญชี',
    signInTab: 'เข้าสู่ระบบ',
    signUpTab: 'สมัครสมาชิก',
    emailPlaceholder: 'อีเมล',
    passwordPlaceholder: 'รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)',
    signInBtn: 'เข้าสู่ระบบ',
    signUpBtn: 'สมัครสมาชิก',
    signingIn: 'กำลังดำเนินการ...',
    signOutBtn: 'ออกจากระบบ',
    refreshStatusBtn: 'รีเฟรชสถานะสิทธิ์',
    pendingApprovalTitle: 'บัญชีรอการอนุมัติสิทธิ์',
    pendingApprovalDesc: 'ผู้ดูแลระบบต้องเปิดสิทธิ์ให้บัญชีก่อนจึงจะสร้างห้องเล่นเพลงได้',
    suspendedTitle: 'บัญชีไม่มีสิทธิ์ใช้งาน',
    checkEmailConfirm: 'สมัครสำเร็จ กรุณาเช็กอีเมลเพื่อยืนยันบัญชีก่อนเข้าสู่ระบบ',
    statusActive: 'พร้อมใช้งาน',
    statusAdmin: 'ผู้ดูแลระบบ',
    autoPlayTitle: 'เล่นเพลงแนะนำอัตโนมัติ',
    autoPlayDesc: 'เติมเพลงใกล้เคียงให้อัตโนมัติเมื่อคิวว่าง ไม่ให้มีเดทแอร์',
    autoPlayBadge: 'แนะนำอัตโนมัติ',
    adminPanelBtn: 'จัดการสิทธิ์ผู้ใช้',
    adminPanelTitle: 'จัดการสิทธิ์ผู้ใช้',
    approveForeverBtn: 'อนุมัติถาวร',
    approve30DaysBtn: '+30 วัน',
    suspendBtn: 'ระงับ',
    expiresLabel: 'หมดอายุ',
    noUsersYet: 'ยังไม่มีผู้ใช้ในระบบ',
    adminUpdatedToast: 'อัปเดตสิทธิ์แล้ว',
    verifyEmailTitle: 'ยืนยันอีเมลของคุณ',
    verifyEmailDesc: 'เราส่งลิงก์ยืนยันไปที่อีเมลด้านล่างแล้ว',
    verifyEmailHint: 'กรุณาเปิดกล่องจดหมาย (หรือโฟลเดอร์สแปม) แล้วกดลิงก์เพื่อยืนยันบัญชี',
    resendEmailBtn: 'ส่งอีเมลยืนยันอีกครั้ง',
    resendCooldownBtn: 'ส่งอีกครั้งได้ใน {sec} วินาที',
    resendEmailSent: 'ส่งอีเมลยืนยันอีกครั้งแล้ว',
    backToSignInBtn: 'กลับไปหน้าเข้าสู่ระบบ',
    emailConfirmedTitle: 'ยืนยันอีเมลสำเร็จ',
    emailConfirmedDesc: 'บัญชีของคุณยืนยันอีเมลเรียบร้อยแล้ว พร้อมใช้งานทันที',
    continueToAppBtn: 'เริ่มใช้งาน',
    emailConfirmErrorTitle: 'ลิงก์ยืนยันอีเมลไม่ถูกต้องหรือหมดอายุ',
    emailConfirmErrorDesc: 'กรุณาเข้าสู่ระบบหรือขอลิงก์ยืนยันอีเมลใหม่อีกครั้ง',
    ytFallbackBadge: 'โหมดสำรอง YouTube · เปิดจอค้างไว้',
    ytFallbackError: 'เล่นเพลงนี้ผ่านโหมดสำรองไม่สำเร็จ (คลิปอาจปิดการฝัง)',
  },
  en: {
    appName: 'listentogether',
    tagline: 'Pass the queue in one car. Clean, quiet, and effortless to glance at.',
    nicknameLabel: 'Your nickname',
    nicknamePlaceholder: 'e.g. Ben, Mint, Alex',
    createCardTitle: 'Create Room (Player)',
    createCardDesc: 'Connect this phone to car Bluetooth or speakers and let everyone queue tracks',
    createRoomBtn: 'Create Music Room',
    creatingRoom: 'Creating room...',
    joinCardTitle: 'Join Room',
    joinCardDesc: 'Enter the 6-character room code or paste an invite link',
    roomCodeLabel: 'Room code',
    roomCodePlaceholder: 'e.g. K7P4MX',
    joinRoomBtn: 'Join Room',
    joiningRoom: 'Joining...',
    recentRoomLabel: 'Recent',
    rejoinBtn: 'Rejoin',
    roomCodeRequired: 'Please enter a 6-character room code',
    roomNotFoundTitle: 'Room not found',
    roomNotFoundDesc: 'This room may have expired or the code is incorrect',
    backHome: 'Back to Home',
    connecting: 'Connecting to room...',
    reconnectingBanner: 'Connection lost — reconnecting automatically...',
    hostOfflineBanner: 'Host player disconnected temporarily',
    takeoverHostBtn: 'Take over as Player',
    roomHeaderInfo: 'Room {code} · {count} online',
    hostBadge: 'Host',
    guestBadge: 'Guest',
    openControlBadge: 'Open Control',
    shareBtn: 'Share / QR',
    carModeBtn: 'Car Mode',
    settingsBtn: 'Settings',
    leaveRoom: 'Leave',
    nowPlaying: 'Now Playing',
    nothingPlaying: 'Nothing playing yet',
    nothingPlayingHint: 'Tap “Add to queue” below to start the music',
    requestedBy: 'Added by',
    addedByLabel: 'Added by {name}',
    tapToUnlockAudio: 'Tap to start audio playback',
    tapToUnlockHint: 'One tap unlocks audio; tracks continue seamlessly even when locked',
    loadingAudio: 'Preparing audio...',
    readyForLockscreen: 'Ready',
    audioErrorTitle: 'Could not load audio for this track',
    retryAudio: 'Retry',
    skipTrack: 'Skip track',
    play: 'Play',
    pause: 'Pause',
    restart: 'Restart',
    wakeLockOn: 'Wake Lock: ON',
    wakeLockOff: 'Wake Lock: OFF',
    hostControlsNotice: 'Host controls playback',
    openControlActiveNotice: 'Open Control active',
    addSongCta: 'Add to queue',
    addModalTitle: 'Add song to queue',
    pasteUrlPlaceholder: 'Search song name or paste YouTube URL...',
    pasteBtn: 'Paste',
    addBtn: 'Add',
    searchActionBtn: 'Search',
    addingBtn: 'Searching...',
    searchResultsTitle: 'YouTube Results',
    searchNoResults: 'No matching tracks found',
    closeSearch: 'Close',
    clipboardError: 'Clipboard blocked — paste directly in the input',
    bothDetectedTitle: 'This URL contains both a song and a playlist',
    addSingleSong: 'Add this song only',
    importPlaylist: 'Import playlist (up to 50)',
    mixPlaylistHint: 'Detected a YouTube Mix — choose what to add',
    queueTab: 'Up Next',
    historyTab: 'History',
    emptyQueue: 'Queue is empty',
    emptyQueueHint: 'Tap “Add to queue” below to search or paste a YouTube link',
    emptyHistory: 'No tracks played yet',
    addAgain: 'Add again',
    moveTop: 'Play next',
    moveUp: 'Move up',
    moveDown: 'Move down',
    removeTrack: 'Remove',
    shareTitle: 'Invite friends to queue songs',
    shareSubtitle: 'Scan QR code or share the room code (sign-in required)',
    copyLink: 'Copy invite link',
    copiedLink: 'Copied',
    copyCode: 'Copy code',
    copiedCode: 'Copied',
    nativeShare: 'Share',
    settingsTitle: 'Room Settings & Members',
    openControlTitle: 'Allow everyone to control playback & queue',
    openControlDesc: 'Everyone in the room can play/pause, skip, remove, and reorder tracks',
    updateNickname: 'Save',
    nicknameSaved: 'Nickname updated',
    membersTitle: 'Members',
    makeHost: 'Make Host',
    youLabel: 'You',
    carModeTitle: 'Car Mode',
    exitCarMode: 'Exit Car Mode',
    dimScreen: 'Dim',
    tapAnywhereUndim: 'Tap anywhere to brighten',
    upNext: 'Up Next',
    noUpNext: 'No songs queued',
    addedOneSuccess: 'Added:',
    addedPlaylistSuccess: 'Imported {added} songs from playlist',
    skippedDuplicatesSuffix: ' ({skipped} duplicates skipped)',
    hostPromotedToast: 'You are now the Host Player',
    error_ROOM_NOT_FOUND: 'Room not found or expired',
    error_FORBIDDEN: 'Only the Host can perform this action',
    error_INVALID_URL: 'Invalid URL. Enter a song name or YouTube link',
    error_DUPLICATE_TRACK: 'This song is already playing or in the queue',
    error_LIVESTREAM_NOT_SUPPORTED: 'Livestreams are not supported',
    error_TRACK_TOO_LONG: 'Track exceeds the 2-hour maximum length',
    error_EXTRACTION_FAILED: 'Could not fetch from YouTube. Please try again',
    error_PLAYLIST_EMPTY: 'No playable tracks found in this playlist',
    error_MEMBER_NOT_FOUND: 'Member not found in room',
    error_AUTH_REQUIRED: 'Please sign in to continue',
    error_ACCESS_DENIED: 'Your account does not have access or has been suspended',
    loginSubtitle: 'Sign in to create or join a music room',
    signInToJoinRoom: 'Sign in to join room {code}',
    displayNameOptional: 'Nickname (optional)',
    statusPending: 'Pending',
    suspendedDesc: 'This account has been suspended. Please contact an administrator.',
    profileLoadErrorTitle: 'Could not load account profile',
    profileLoadErrorDesc: 'Please refresh status or sign out and sign in again.',
    authNotConfiguredTitle: 'Authentication not configured',
    authNotConfiguredDesc: 'Please set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY on the server.',
    accountLabel: 'Account',
    signInTab: 'Sign in',
    signUpTab: 'Sign up',
    emailPlaceholder: 'Email',
    passwordPlaceholder: 'Password (6+ characters)',
    signInBtn: 'Sign in',
    signUpBtn: 'Create account',
    signingIn: 'Please wait...',
    signOutBtn: 'Sign out',
    refreshStatusBtn: 'Refresh status',
    pendingApprovalTitle: 'Pending approval',
    pendingApprovalDesc: 'An administrator needs to activate your account before you can host rooms',
    suspendedTitle: 'Account inactive',
    checkEmailConfirm: 'Account created — please check your email to confirm before signing in',
    statusActive: 'Active',
    statusAdmin: 'Admin',
    autoPlayTitle: 'Autoplay similar tracks',
    autoPlayDesc: 'Automatically queue a related track when the queue is empty',
    autoPlayBadge: 'Autoplay',
    adminPanelBtn: 'Manage Users',
    adminPanelTitle: 'User Access',
    approveForeverBtn: 'Approve',
    approve30DaysBtn: '+30d',
    suspendBtn: 'Suspend',
    expiresLabel: 'Expires',
    noUsersYet: 'No users yet',
    adminUpdatedToast: 'Access updated',
    verifyEmailTitle: 'Verify your email',
    verifyEmailDesc: 'We sent a confirmation link to',
    verifyEmailHint: 'Open your inbox (or spam folder) and click the link to activate your account.',
    resendEmailBtn: 'Resend confirmation email',
    resendCooldownBtn: 'Resend available in {sec}s',
    resendEmailSent: 'Confirmation email resent',
    backToSignInBtn: 'Back to sign in',
    emailConfirmedTitle: 'Email verified',
    emailConfirmedDesc: 'Your email has been verified and your account is ready.',
    continueToAppBtn: 'Continue to app',
    emailConfirmErrorTitle: 'Confirmation link invalid or expired',
    emailConfirmErrorDesc: 'Please sign in or request a new confirmation email.',
    ytFallbackBadge: 'YouTube fallback · Keep screen on',
    ytFallbackError: 'Fallback playback failed (embedding may be disabled)',
  },
} as const;

export type TranslationKey = keyof typeof translations.th;

interface I18nContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  tError: (errorCode?: ErrorCode, fallback?: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [lang, setLangState] = useState<Language>(() =>
    localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'th'
  );

  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem(LANG_KEY, lang);
  }, [lang]);

  const setLang = (next: Language) => setLangState(next);

  const t = (key: TranslationKey, vars?: Record<string, string | number>) => {
    let text: string = translations[lang][key] || translations.th[key] || key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replace(`{${k}}`, String(v));
      }
    }
    return text;
  };

  const tError = (errorCode?: ErrorCode, fallback?: string) => {
    if (!errorCode) return fallback || translations[lang].error_EXTRACTION_FAILED;
    const key = `error_${errorCode}` as TranslationKey;
    return translations[lang][key] || fallback || errorCode;
  };

  return (
    <I18nContext.Provider value={{ lang, setLang, t, tError }}>
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}

export const BrandLogo: React.FC<{ width?: number; height?: number }> = ({
  width = 36,
  height = 24,
}) => (
  <svg
    width={width}
    height={height}
    viewBox="0 0 48 32"
    fill="none"
    aria-hidden="true"
    className="shrink-0"
  >
    <circle cx="16" cy="16" r="12" fill="currentColor" />
    <circle cx="32" cy="16" r="11" stroke="currentColor" strokeWidth="2.5" />
  </svg>
);

export const LanguageToggle: React.FC = () => {
  const { lang, setLang } = useI18n();
  return (
    <div className="inline-flex items-center rounded-full bg-[#1C1C1C] border border-[#404040] p-0.5 text-xs font-medium">
      {(['th', 'en'] as const).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLang(code)}
          className={`px-2.5 py-1 rounded-full transition-colors cursor-pointer ${
            lang === code ? 'bg-white text-[#0B0B0B] font-semibold' : 'text-[#A3A3A3] hover:text-white'
          }`}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
};
