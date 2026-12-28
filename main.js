// 편의성 모음 (Quick Actions) for SillyTavern
import { MODULE, getSettings, paintPalette } from './settings.js';
import { initDeleteButton, applyDeleteButtonSetting } from './delete-button.js';
import { initChatPicker } from './chat-picker.js';
import { initNameOverride, applyNameSettings } from './name-override.js';
import { initSelectionTools } from './selection-tools.js';
import { initLayoutManager, applyLayoutSettings } from './layout-manager.js';
import { openLayoutEditor } from './layout-editor.js';
import { createInlineSelect } from './inline-select.js';
import { FOOTER_LOOKS, FOOTER_POSITIONS, TOP_LOOKS, footerLook, footerSample, topLook, topSample, initMessageTools, applyMessageToolSettings } from './message-tools.js';
import { drawAlertIcon, pickAlertIcon } from './alert-icon.js';
import { initCharacterPictures } from './character-pictures.js';
import { ALERT_COUNTS, ALERT_SIZES, applyReplyAlerts, initReplyAlerts } from './reply-alerts.js';
import { FLOATING_LAYOUTS, orderedFloatingButtons, initFloatingPanel, applyFloatingSettings, pickMenuItems } from './floating-panel.js';
import { ICON_SETS, dressIcon, setOf } from './shortcut-icons.js';
import { QR_MODES, initQrBar, applyQrPreset } from './qr-bar.js';
import { initQrInput, refreshQrMessage } from './qr-input.js';
import { initStatusGuard } from './status-guard.js';
import { PLACEHOLDER_MODES, initDisplayTweaks, applyDisplayTweaks, syncPlaceholder } from './display-tweaks.js';
import { FOLDER_AREAS, initFolders, applyFolders } from './folders.js';
import { initPresetFolders, applyFolderButtons } from './preset-folders.js';
import { initPresetReplace, applyPresetReplace } from './preset-replace.js';
import { initToggleSets, applyToggleSets } from './prompt-toggle-sets.js';
import { applyCharacterHome } from './character-home.js';
import { applyChatPhoto } from './chat-photo.js';
import { applyWritingSlots } from './writing-slots.js';
import { SWITCH_PLACES, applyPromptSwitch, switchInShortcuts } from './prompt-switch.js';
import { applyRunnerReplace } from './runner-replace.js';
import { initRangeDelete, applyRangeDelete } from './range-delete.js';
import { initSaveGuard } from './save-guard.js';
import { initErrorLog } from './error-log.js';
import { initVertexProfileFix } from './vertex-profile-fix.js';
import { initCharListTools, applyCharListTools } from './char-list-tools.js';
import { initChatExport, applyChatExport } from './chat-export.js';
import { initChatName, applyChatName } from './chat-name.js';
import { initChatNewName } from './chat-new-name.js';
import { initChatReplace, applyChatReplace } from './chat-replace.js';
import { initChatSearch, applyChatSearch } from './chat-search.js';
import { initChatSort, applyChatSort } from './chat-sort.js';
import { initChatManage, applyChatManage } from './chat-manage.js';
import { initMessageTrash, applyMessageTrash, purge as purgeTrash } from './message-trash.js';
import { initSwipeList, applySwipeList } from './swipe-list.js';
import { initBackupView, applyBackupView } from './backup-view.js';
import { initKoFill, applyKoFill } from './ko-fill.js';
import { MAX_RETRIES, EMPTY_REPLY_MODES, EMPTY_RETRY_KINDS, retryKindOn, emptyReplyMode, initEmptyReply } from './empty-reply.js';
import { initPromptCopy, applyPromptCopy } from './prompt-copy.js';
import { initPromptRenderFix } from './prompt-render-fix.js';
import { DEFAULT_TRANSLATE_PROMPT, initEntryTranslate, applyEntryTranslate } from './entry-translate.js';
import { initExtensionLinks, applyExtensionLinks, pickExtensionLinks } from './extension-links.js';
import { initWorldPicker, applyWorldPicker } from './world-pick.js';
import { initPersonaTools, applyPersonaTools } from './persona-tools.js';

const TOOLBAR_POSITIONS = [
    { value: 'dock', label: '버튼 위치: 화면 아래' },
    { value: 'above', label: '버튼 위치: 선택한 글자 위' },
    { value: 'below', label: '버튼 위치: 선택한 글자 아래' },
];
// Shortcut chips: hold this long to pick one up; a finger moving more before that is scrolling
const CHIP_HOLD_MS = 400;
const CHIP_TOLERANCE = 8;


/** Every feature: setting key → [name, description]. The description's first sentence shows
 * under the name; all of it is the feature's help. */
const FEATURES = Object.freeze({
    characterHome: ['캐릭터 홈', '시작 화면에서 최근 채팅과 캐릭터를 한눈에 봅니다.\n· 캐릭터 홈을 켜면 기본 시작 화면의 ‘최근 채팅 펼치기’는 보이지 않습니다.\n· 맨 위 카드를 누르면 대화를 이어갑니다. 옆으로 밀면 다른 채팅이 보입니다. 검색창 옆 시계 버튼에서 최근 채팅 수를 정합니다.\n· 동그란 사진은 즐겨찾기한 캐릭터입니다. ‘전체’에서 이름 앞의 별을 누르면 즐겨찾기에서 빠집니다.\n· 태그 아이콘으로 목록을 걸러 보고 옆 버튼으로 카드 보기와 목록 보기를 전환합니다.\n· 캐릭터 사진을 누르면 채팅이 열립니다. ‘채팅 목록 먼저 열기’를 켜면 대화를 직접 고를 수 있습니다. 채팅을 닫고 돌아오면 보던 자리와 검색어가 그대로 남습니다.\n· 이름 옆 ⋮에서 즐겨찾기, 태그, 캐릭터 정보를 편집합니다. 목록 보기에서는 세 버튼이 항상 보입니다. 수정한 내용은 자동으로 저장됩니다.\n· 편집 창에서 사진을 누르면 이 캐릭터의 사진들이 나옵니다. 왕관을 누르면 보고 있는 사진이 대표 사진이 되고, 원래 대표 사진은 목록에 남습니다. 내보내기에서 사진들을 카드에 함께 담을 수 있습니다.\n· 편집 창의 사진 아래에서 로어북과 페르소나를 연결합니다. ‘더 보기’에서 카드를 교체하거나 복제·삭제합니다.\n· ···에서 파일이나 URL로 캐릭터를 불러오고 캐릭터·그룹을 만듭니다. ‘태그 관리’에서 태그 이름과 색을 바꾸거나 태그를 삭제합니다.\n· 카드를 길게 누르면 여러 캐릭터의 즐겨찾기와 태그를 바꾸거나 한꺼번에 복제·삭제할 수 있습니다.'],
    chatPhoto: ['채팅별 프로필 사진', '같은 캐릭터도 채팅마다 다른 사진을 쓸 수 있습니다.\n· 메시지 옆 캐릭터 사진을 누른 뒤 큰 사진 아래에서 ＋로 사진을 추가합니다. 캐릭터마다 최대 20장까지 등록할 수 있습니다.\n· 작은 사진을 누르면 이 채팅에 적용됩니다. 맨 앞 사진을 누르면 원래 사진으로 돌아갑니다.\n· 캐릭터 편집창에서 사진을 눌러도 같은 사진들이 나옵니다. 왕관을 누르면 보고 있는 사진이 대표 사진이 됩니다. 카드를 내보낼 때 추가 사진도 함께 담을 수 있습니다.\n· 추가한 사진은 같은 캐릭터의 다른 채팅에서도 쓸 수 있습니다. 사진을 삭제하면 그 사진을 쓰던 채팅은 모두 원래 사진으로 돌아갑니다.\n· 그룹 채팅과 내 프로필 사진에는 적용되지 않습니다.'],
    sharedPrompts: ['프롬프트 스위치', '채팅 중에 프롬프트 항목을 바로 켜고 끕니다.\n· 버튼을 누르면 입력창 위에 목록이 열립니다. 버튼을 한 번 더 누르거나 목록 밖을 누르면 닫힙니다. 버튼 위치는 바로가기, 입력창, 마법봉 메뉴 중에서 고릅니다.\n· ‘공통’에 추가한 글은 어떤 프롬프트를 사용하든 함께 보냅니다. ＋로 직접 쓰거나 ‘가져오기’로 저장한 항목을 가져옵니다. 같은 글이 이미 켜져 있으면 ‘중복’으로 표시하고 한 번만 보냅니다.\n· 프롬프트 이름 옆의 ‘고르기’를 눌러 자주 바꾸는 항목을 등록합니다. 선택한 항목은 프롬프트별로 기억합니다.\n· 프롬프트 이름을 눌러 다른 프롬프트로 전환합니다. 저장하지 않은 변경 사항이 있으면 저장할지 묻습니다. ‘빠른 전환’을 켜 두면 저장한 조합도 적용할 수 있습니다.\n· 항목을 길게 누르면 공통 글을 수정·삭제하거나 현재 프롬프트의 항목을 스위치 목록에서 뺄 수 있습니다.\n· ‘묶기’를 누르고 항목을 고른 뒤 다시 ‘묶기’를 눌러 이름을 입력합니다. 묶음을 누르면 접히고, 길게 누르면 이름을 바꾸거나 묶음을 해제할 수 있습니다.'],
    noteSlots: ['작가 노트 저장·전환', '작가 노트를 여러 개 저장해 두고 바꿔 씁니다.\n· ‘새 슬롯’으로 현재 노트에 이름을 붙여 저장합니다. ‘저장’을 누르면 선택한 슬롯에 덮어씁니다.\n· 노트 위에서 슬롯을 고르면 내용과 위치, 깊이, 주기가 현재 채팅에 적용됩니다.\n· ‘다른 채팅에서 가져오기’를 눌러 같은 캐릭터의 노트를 확인하고 ‘이 노트 넣기’로 가져옵니다.\n· 기본 작가 노트 위의 버튼으로 현재 노트를 기본값으로 저장하거나 기본 노트를 가져옵니다.\n· 노트를 적용하거나 슬롯을 삭제한 직후 알림을 누르면 되돌릴 수 있습니다.'],
    runnerReplace: ['태번 헬퍼 코드 교체', '스크립트의 이름과 설정을 유지하고 코드만 바꿉니다.\n· 스크립트 옆 ···에서 내보내기 옆 교체 버튼을 누르고 .json 또는 .js 파일을 선택합니다.\n· 목록 순서, 켜짐 상태, 저장된 값도 유지됩니다. 교체 직후 알림을 누르면 되돌릴 수 있습니다.'],
    deleteButton: ['삭제', '메시지의 연필 옆에 삭제 버튼을 표시합니다.\n· 편집 화면을 열지 않고 메시지를 지울 수 있습니다. 실리태번의 삭제 확인 설정을 따릅니다.\n· 삭제 확인이 켜져 있고 마지막 답변이 여러 개라면, 지금 보고 있는 답변만 지울지 선택할 수 있습니다.'],
    footerSwipe: ['답변 넘기기 버튼', '마지막 답변 아래에 이전·다음 버튼이 생깁니다.\n· 기본 화살표 대신 ‹ 1/3 ›처럼 답변 번호와 버튼이 표시됩니다. 모양과 위치를 바꿀 수 있습니다.\n· 일반 채팅에서 마지막 답변까지 본 뒤 ›를 누르면 새 답변이 생성됩니다.\n· 아직 대화를 시작하지 않은 첫 인사말이나 숨긴 메시지는 마지막에서 처음으로 돌아갑니다.'],
    messageTop: ['메시지 처음으로 버튼', '메시지 아래에 첫 줄로 올라가는 버튼이 생깁니다.\n· 긴 답변을 읽다가 처음으로 돌아갈 때 씁니다.\n· 모양을 ‘맞춤’으로 두면 답변 넘기기 버튼과 같은 모양이 됩니다. 따로 고를 수도 있습니다.'],
    replyAlerts: ['최근 알림', '화면에 떴던 알림을 입력창 위 종 아이콘에 모아 둡니다.\n· 답변을 받지 못하면 종에 빨간 표시가 뜹니다. 다른 앱을 보는 동안 실패해도 돌아와서 확인할 수 있습니다. 실패한 답변은 캐릭터와 채팅, 이유가 함께 나오고, 누르면 오류 내용이 펼쳐집니다.\n· 아이콘을 길게 누른 채 끌면 원하는 곳으로 옮길 수 있습니다. 크기와 모양도 바꿀 수 있고, 내 사진을 넣을 수도 있습니다.\n· 답변을 받는 중에 브라우저가 페이지를 닫거나 새로고침한 경우도 알려 줍니다. 직접 멈춘 답변은 넣지 않습니다.\n· 알림은 이 기기에 저장됩니다. 보관할 개수를 넘으면 오래된 것부터 사라집니다.'],
    swipeList: ['답변 목록 보기', '답변 번호를 누르면 다른 답변도 한눈에 볼 수 있습니다.\n· 같은 메시지의 여러 답변을 스와이프라고 합니다. 카드마다 번호, 글자 수와 첫 부분이 보입니다. 보고 있는 답변에는 ‘현재 답변’이 표시됩니다.\n· 카드를 누르면 그 답변으로 바뀝니다. 오른쪽 위 버튼으로 전문을 읽을 수 있습니다.\n· 번역문을 보고 있다면 카드에도 번역문이 표시됩니다. 크게 보기에서 원문과 번역문을 전환합니다.\n· ‘여러 개 고르기’로 답변을 한꺼번에 삭제할 수 있습니다. 하나는 남겨야 합니다. 메시지 휴지통을 켜 두면 삭제한 답변도 보관됩니다.'],
    selectionTools: ['선택한 부분 수정·삭제', '메시지에서 원하는 부분만 골라 고치거나 지웁니다.\n· ‘수정’을 누르면 선택한 부분만 편집합니다. 번역문을 보고 있다면 번역문이 열립니다. 원문을 고치려면 ‘원문 전환’을 누르고 선택 범위를 확인하세요.\n· ‘삭제’를 누르면 선택한 부분만 지웁니다. 번역된 메시지라면 원문과 번역문 중 어디에서 지울지 고릅니다. 삭제 직후 알림을 누르면 되돌릴 수 있습니다.\n· 버튼은 화면 아래나 선택한 글 위·아래에 표시할 수 있습니다.'],
    emptyReplyDelete: ['빈 답변 자동 처리', '빈 답변을 지울지, 다시 생성할지 선택합니다.\n· 글과 추론 내용, 사진, 파일이 모두 없을 때만 빈 답변으로 봅니다. QR로 만든 답변에도 적용됩니다. 직접 생성을 중단한 경우에는 작동하지 않습니다.\n· ‘지우기만’을 선택하면 여러 답변 중 비어 있는 답변만 삭제합니다. 자동으로 지운 빈 답변은 휴지통에 남지 않습니다.\n· ‘다시 생성만’은 빈 답변을 남겨 두고 새 답변을 만듭니다. ‘지우고 다시 생성’은 빈 답변을 먼저 삭제합니다.\n· 다시 생성은 설정한 횟수만큼만 시도합니다. 최대 10번까지 설정할 수 있습니다.\n· 답변이 아예 생성되지 않아도 선택한 오류가 발생하면 다시 시도합니다. ‘요청 많음 (429)’ 오류는 5초 뒤에 다시 시도합니다.'],
    keepStatusPanels: ['상태창 자동 복구', '상태창이 코드로 보이면 자동으로 다시 그립니다.\n· 번역하거나 채팅을 다시 연 뒤 태번 헬퍼의 HTML 화면이 깨질 때 작동합니다. 번역문은 바뀌지 않습니다.\n· 계속 코드가 보이면 ‘다시 그리기’를 켜고 해당 메시지에서 ⟳를 누르세요.'],
    redrawButton: ['다시 그리기', '메시지 메뉴에 화면을 다시 그리는 ⟳ 버튼을 추가합니다.\n· 상태창이 코드로 보일 때 사용합니다. 메시지 내용은 바뀌지 않습니다.\n· 답변 생성 중에는 사용할 수 없습니다.'],
    chatPicker: ['채팅 목록 먼저 열기', '캐릭터를 누르면 이어갈 채팅을 고를 수 있습니다.\n· 캐릭터 목록과 즐겨찾기, 캐릭터 홈에서 사용할 수 있습니다. 아직 채팅이 없으면 새 채팅이 열립니다.\n· 목록에서 채팅 이름을 바꾸거나 채팅을 내보내고, 옮기고, 삭제할 수 있습니다. ZIP 아이콘 옆 목록 버튼으로 여러 채팅을 선택합니다.\n· 위쪽에서 전체 채팅을 ZIP 파일로 내보내거나 불러옵니다. 채팅 하나만 가져오거나 백업을 볼 수도 있습니다.\n· 해골 버튼을 누르면 캐릭터 자체를 삭제하는 확인 창이 열립니다.'],
    chatExportAll: ['전체 내보내기·불러오기', '한 캐릭터의 채팅 전체를 ZIP 파일 하나로 받습니다.\n· 기본 채팅 목록의 ‘채팅 가져오기’ 옆에서 ZIP 아이콘을 누릅니다.\n· 폴더 아이콘으로 ZIP 파일이나 여러 .jsonl 파일을 불러옵니다. 기존 채팅과 이름이 겹치면 새 이름 뒤에 (2)를 붙입니다.'],
    chatSort: ['정렬', '마지막 대화 시각이나 채팅을 만든 날짜로 정렬합니다.\n· ‘마지막 대화순’은 마지막 메시지가 최신인 채팅부터 보여 줍니다.\n· ‘최근에 만든 순’과 ‘먼저 만든 순’은 채팅을 만든 날짜를 기준으로 합니다. 이름에 날짜가 없으면 처음 한 번 파일에서 확인하므로 시간이 걸릴 수 있습니다.\n· 기본 채팅 목록과 편의성 모음의 채팅 목록에 같은 순서를 적용합니다.'],
    newChatName: ['새 채팅 이름 입력', '새 채팅을 시작할 때 이름을 직접 정할 수 있습니다.\n· 이름을 입력하거나 추천 이름을 고릅니다. 비워 두면 캐릭터 이름과 날짜를 사용합니다. 이름이 겹치면 뒤에 (2)를 붙입니다.\n· 취소하면 채팅을 만들지 않습니다. 편의성 모음의 채팅 목록에서도 이름을 정할 수 있습니다.\n· 캐릭터를 처음 열 때 자동으로 생기는 채팅과 그룹 채팅에서는 이름을 묻지 않습니다.'],
    branchName: ['분기에 원본 이름 넣기', '분기 이름에 원본 채팅 이름을 자동으로 넣습니다.\n· 메시지에서 분기를 만들면 ‘Branch - 원본 채팅 이름 - 시간’ 형식으로 저장합니다.\n· 원본 이름에 붙은 날짜는 뺍니다. 분기에서 다시 분기를 만들어도 Branch는 한 번만 붙습니다.\n· 그룹 채팅에는 적용되지 않습니다. 원본으로 돌아가는 방법은 그대로입니다.'],
    chatManage: ['이동·일괄 편집', '채팅을 다른 캐릭터로 옮기거나 여러 채팅을 한꺼번에 정리합니다.\n· 삭제 버튼 왼쪽 화살표를 누르고 옮길 캐릭터를 고릅니다. 같은 이름이 있으면 뒤에 (2)를 붙입니다.\n· 목록 버튼으로 여러 채팅을 골라 이동하거나 삭제할 수 있습니다. 내보낼 때는 ZIP 파일 하나로 받습니다.\n· 그룹 채팅에서는 사용할 수 없습니다.'],
    chatQuickRename: ['이름 바꾸기', '페르소나나 캐릭터 이름을 채팅 이름으로 씁니다.\n· 연필 옆 사람 모양 버튼을 누르고 원하는 이름을 선택합니다. 채팅을 만든 날짜도 붙일 수 있습니다.\n· 채팅에 고정한 페르소나를 먼저 사용합니다. 없으면 마지막으로 쓴 페르소나, 캐릭터에 연결한 페르소나, 기본 페르소나, 현재 페르소나 순으로 선택합니다.'],
    rangeDelete: ['범위 삭제', '처음과 끝 메시지를 눌러 그 구간만 삭제합니다.\n· 입력창 왼쪽 ☰에서 ‘메시지 범위 삭제’를 선택합니다. 처음과 끝에 누른 메시지도 포함됩니다.\n· 입력창 자리의 삭제 버튼에 표시된 개수를 확인하고 누릅니다. ‘취소’를 누르면 삭제하지 않고 닫습니다.'],
    rangeHide: ['범위 숨기기', '선택한 메시지를 채팅에 남겨 두고 AI에게 보내지 않습니다.\n· 입력창 왼쪽 ☰에서 ‘메시지 범위 숨기기’를 선택하고 처음과 끝 메시지를 누른 뒤 ‘숨기기’를 누릅니다.\n· 눈 모양 버튼으로 숨기기를 해제할 수 있습니다.\n· 바로가기의 ‘메시지 숨기기·삭제’에서는 메시지 번호를 입력하거나 목록에서 고릅니다. 이 설정과 별도로 작동합니다.'],
    messageTrash: ['메시지 휴지통', '삭제한 메시지와 답변을 채팅별로 보관합니다.\n· ☰에서 ‘휴지통’을 열고 ‘복원’을 누르면 메시지가 원래 자리로 돌아갑니다.\n· 같은 메시지에서 삭제한 답변 후보는 한데 모입니다. 복원하면 후보 목록 끝에 추가됩니다. 메시지 자체가 없으면 원래 자리에 새로 만듭니다.\n· 자동으로 삭제한 빈 답변은 보관하지 않습니다.\n· 보관 기간이 지나면 실리태번을 시작할 때 삭제합니다. 최대 개수를 넘으면 채팅별로 오래된 항목부터 삭제합니다.\n· 채팅을 삭제하면 해당 휴지통도 사라집니다. 휴지통은 백업과 별도로 서버 공간을 사용합니다.'],
    backupView: ['백업 보기', '백업을 미리 보고 새 채팅으로 불러옵니다.\n· 채팅 목록에서 ‘Backups’를 누르면 현재 캐릭터나 그룹의 백업이 최신순으로 보입니다. ‘전체’를 누르면 다른 백업도 볼 수 있습니다.\n· 저장 시각과 메시지 수로 백업을 찾습니다. 이전 목록을 먼저 보여 주고 새로 생긴 백업만 찾아 추가합니다. 처음 열 때나 다른 기기에서 채팅했을 때는 전체를 읽느라 오래 걸립니다. 빠진 백업이 있으면 회전 화살표를 눌러 전체를 다시 읽습니다.\n· ‘보기’에서 긴 메시지를 누르면 전체 내용이 펼쳐집니다. 불러와도 현재 채팅은 그대로 남습니다.'],
    chatReplace: ['단어 바꾸기', '현재 채팅에서 단어나 문구를 한꺼번에 바꿉니다.\n· ☰에서 ‘채팅 단어 바꾸기’를 엽니다. 번역문도 함께 바뀝니다. 다른 답변을 제외하려면 ‘다른 답변(스와이프)에서도 바꾸기’를 끕니다.\n· 메시지 번호로 범위를 정합니다. 두 칸을 모두 비우면 채팅 전체가 대상입니다. 검색 결과 수를 누르고 바꾸지 않을 곳의 체크를 해제합니다.\n· ‘단어 단위로만’을 켜고 20을 찾으면 ‘20년’과 ‘(20)’은 포함되고 ‘2025’는 제외됩니다.\n· 새로고침 전까지 알림이나 창의 ‘되돌리기’로 취소할 수 있습니다. 답변 생성 중에는 사용할 수 없습니다.'],
    chatSearch: ['찾기', '이전 메시지까지 검색해 가장 최근 결과부터 보여 줍니다.\n· ☰에서 ‘채팅에서 찾기’를 누르고 위쪽 검색창에 단어를 입력합니다. 아직 화면에 불러오지 않은 메시지도 검색합니다.\n· ▲를 누르면 더 오래된 메시지로, ▼를 누르면 더 최근 메시지로 이동합니다. 현재 결과는 진한 주황색으로 표시됩니다.\n· 아래에는 메시지 번호와 그 안에서 몇 번째로 나온 단어인지 표시됩니다. ✕를 누르면 검색이 끝납니다.\n· 휴대폰에서는 엔터로 검색합니다. 컴퓨터에서는 엔터를 누를 때마다 다음 결과로 이동합니다.'],
    welcomeRecent: ['최근 채팅 펼치기', '기본 시작 화면에 최근 채팅을 모두 펼칩니다.\n· ‘캐릭터 홈’을 함께 켜면 기본 시작 화면이 보이지 않습니다.\n· 어시스턴트 메시지, 로고, 버전 정보, 링크와 임시 채팅 버튼은 숨깁니다.'],
    charListTools: ['즐겨찾기·태그 바로 편집', '채팅을 열지 않고 캐릭터 목록에서 즐겨찾기와 태그를 바꿉니다.\n· 캐릭터 옆의 ☆를 누르면 즐겨찾기를 바꾸고, 태그 버튼을 누르면 태그를 편집할 수 있습니다.'],
    personaTools: ['페르소나 목록 정리', '메모와 폴더로 페르소나를 찾고 연결된 캐릭터를 확인합니다.\n· 이름 아래에 메모를 적으면 목록에서 설명 대신 메모가 보입니다. 메모로도 검색할 수 있습니다.\n· 이름 옆 사진은 이 페르소나를 연결했거나 채팅에 고정한 캐릭터입니다. 채팅 중에는 현재 캐릭터와 연결된 페르소나만 볼 수 있습니다.\n· 목록 위에서 폴더를 만들고 페르소나를 넣습니다. 폴더를 누르면 그 안의 페르소나만 보입니다.\n· 일주일에 한 번 모든 채팅을 읽어 고정된 페르소나를 확인합니다. 직접 연 채팅은 바로 반영됩니다.'],
    hdAvatars: ['프로필 사진 고화질로 보기', '채팅과 캐릭터 목록에 원본 사진을 표시합니다.\n· 화면에 보이는 사진부터 원본을 불러옵니다. 사진이 많아 목록이 느려질 때는 이 기능을 끄면 도움이 됩니다.'],
    qrBar: ['QR 버튼 정리', '빠른 답장(QR) 버튼을 세트마다 한 줄로 모읍니다.\n· 줄을 옆으로 밀면 나머지 버튼을 볼 수 있습니다.\n· 마법봉 옆 ▲▼ 버튼, 입력창 위의 얇은 막대, 세트 이름 중 무엇을 눌러 펼칠지 선택합니다.'],
    qrHistory: ['QR 입력창 도구', '입력한 글을 지우거나 복사하고 최근 기록을 불러옵니다.\n· 왼쪽 버튼으로 입력한 글을 지우거나 복사합니다. 오른쪽 버튼으로 최근 입력 기록을 엽니다.\n· 기본으로 모든 채팅의 최근 입력 3개와 현재 채팅의 최근 입력 2개를 보여 줍니다. 표시 개수는 바꿀 수 있습니다.\n· 글을 쓰다가 기록을 누르면 쓰던 글이 기록 맨 위에 남습니다. 입력창을 닫으면 사라집니다.'],
    qrKeep: ['QR 입력 보관함', '자주 쓰는 글을 저장해 두고 QR 입력창에 넣습니다.\n· 책갈피를 누르면 입력한 글이 저장됩니다. 다시 누르면 보관함에서 빠집니다.\n· 입력칸 아래 목록을 옆으로 밀어 글을 고릅니다. 입력 중에는 일치하는 글만 보입니다. 쉼표가 있으면 마지막 쉼표 뒤의 글로 찾습니다.\n· 연필 버튼으로 글을 추가하거나 수정·삭제합니다. 줄바꿈도 그대로 저장됩니다.\n· 폴더 없이도 저장할 수 있습니다. 편집 중에 체크 옆의 목록 버튼을 누르면 여러 글을 골라 폴더로 옮기거나 삭제할 수 있습니다. 폴더를 연 상태에서는 폴더 모양 버튼으로 이미 보관한 글을 골라 넣습니다.'],
    qrSwipe: ['QR 답변 다시 생성', '마지막 답변을 넘기면 같은 입력으로 QR을 다시 실행합니다.\n· 새 결과는 같은 메시지의 답변 후보로 추가됩니다.\n· 기능을 켠 뒤 QR로 만든 메시지부터 적용됩니다.'],
    hideInputPlaceholder: ['입력창 안내 문구', '빈 입력창에 보이는 문구를 숨기거나 바꿉니다.\n· ‘숨기기’를 선택하면 문구가 사라집니다. ‘바꾸기’를 선택하고 원하는 문구를 입력합니다. 입력란을 비우면 기본 문구가 보입니다.'],
    floatingPanel: ['바로가기 버튼', '메시지 이동·삭제 등 자주 쓰는 기능을 한곳에 모읍니다.\n· 표시할 버튼을 선택합니다. 버튼을 길게 눌러 끌면 순서가 바뀝니다.\n· 입력창 위에 항상 표시하거나 ⋯로 열고 닫을 수 있습니다. 화면에 띄운 버튼은 길게 눌러 옮기고 가로나 세로로 펼칠 수 있습니다.\n· ‘아이콘’에서 전체 모양을 바꾸거나 버튼 하나만 바꿉니다. 전체를 바꾸면 ⋯와 프롬프트 스위치도 바뀝니다. 직접 추가한 메뉴 항목은 원래 아이콘을 유지합니다.\n· ‘메뉴 항목 추가’에서 마법봉, 옵션 메뉴, 입력창의 버튼이나 확장 설정을 추가합니다.\n· 한 메시지씩 이동할 때는 화면 맨 위 메시지가 기준입니다. 버튼을 길게 누르면 천천히 스크롤됩니다.\n· ‘메시지 숨기기·삭제’에서 위쪽은 숨기기·해제, 아래쪽은 삭제입니다. 시작 번호를 비우면 처음부터, 끝 번호를 비우면 마지막까지 적용됩니다. ‘목록 보기’를 누르면 목록에서도 고를 수 있습니다.\n· ‘마지막 메시지 삭제’를 누르면 마지막 답변이 여러 개일 때 현재 답변만 지울지 선택할 수 있습니다.'],
    rangeStepButtons: ['범위 선택 중 이동 버튼', '삭제하거나 숨길 범위를 고를 때 위아래로 이동합니다.\n· 한 메시지씩 이동하거나 채팅의 처음과 끝으로 바로 갈 수 있습니다.\n· 바로가기를 꺼도 사용할 수 있습니다.'],
    presetReplace: ['프롬프트 파일로 덮어쓰기', '새 파일과 기존 프롬프트를 비교하고 바꿀 내용을 고릅니다.\n· ‘프롬프트 관리’에서 바꿀 프롬프트 옆의 교체 버튼을 누릅니다. 선택 칸 옆 버튼은 현재 프롬프트를 교체합니다.\n· ‘변경’, ‘추가’, ‘제외’를 눌러 변경 사항을 확인합니다. 항목 이름을 누르면 기존 내용과 새 내용 중 하나를 선택하거나 항목을 뺄 수 있습니다.\n· 새 파일에 없거나 직접 뺀 항목은 ‘제외’에 모입니다. ＋를 누르면 원래 위치 근처로 돌아갑니다.\n· 〓를 누른 뒤 옮길 위치를 누릅니다. ⇈와 ⇊로 맨 위나 맨 아래로 옮길 수 있습니다.\n· ‘설정’ 탭에서 값이 달라진 항목을 선택합니다. 프록시와 주소 등 연결 설정은 기존 값을 유지합니다.\n· 이름은 새 파일 이름으로 바뀝니다. 이름이 겹치면 기존 이름을 유지합니다. 폴더와 빠른 전환, 채팅 연결은 유지됩니다.\n· 교체 직후 알림을 누르면 되돌릴 수 있습니다.'],
    presetFolders: ['프롬프트 폴더 관리', '프롬프트를 폴더로 정리하고 이름으로 찾습니다.\n· 프롬프트 선택 칸을 누르면 목록이 열립니다. 검색하면 폴더 안의 항목도 보입니다. 새 프롬프트는 맨 위에 표시됩니다.\n· ‘프롬프트 관리’에서 폴더를 만들고 여러 프롬프트를 옮기거나 삭제합니다. ≡를 끌거나 ≡를 누른 뒤 원하는 위치를 눌러 순서를 바꿉니다.\n· ‘전체’에서 폴더를 누르면 바로 펼쳐집니다. 목록을 닫으면 폴더가 다시 접힙니다.'],
    promptImport: ['항목 가져오기', '다른 프롬프트의 항목을 복사해 현재 목록에 추가합니다.\n· 목록 아래 ✚ 옆 버튼을 누릅니다. 폴더나 이름으로 프롬프트를 찾고 가져올 항목을 고릅니다. 켜짐 상태도 함께 복사됩니다.\n· 기본 위치는 맨 아래입니다. ‘넣을 위치’에서 항목을 고르면 그 아래에 추가됩니다. 맨 위도 선택할 수 있습니다.\n· ‘넣기’를 누른 뒤 다른 항목을 계속 가져올 수 있습니다. 방금 추가한 항목에는 ‘가져옴’이 표시됩니다. ↩를 누르면 해당 항목만 뺍니다.'],
    promptReplace: ['항목 교체', '기존 항목 하나를 다른 프롬프트의 항목으로 바꿉니다.\n· ···에서 ‘다른 프롬프트 항목으로 교체’를 누릅니다. 선택한 항목의 이름, 내용, 역할과 삽입 위치 설정을 가져옵니다.\n· 현재 목록에서의 순서와 켜짐 상태는 유지됩니다. 교체 직후 알림을 누르면 되돌릴 수 있습니다.'],
    promptTapMove: ['눌러서 이동', '원하는 위치를 눌러 항목 순서를 바꿉니다.\n· 옮길 항목 왼쪽의 ☰를 누른 다음 원하는 위치의 항목을 누릅니다.\n· ☰를 다시 누르거나 목록 바깥을 누르면 취소됩니다.'],
    toggleSetChips: ['빠른 전환', '켜 둔 항목의 조합을 저장하고 한 번에 다시 적용합니다.\n· ‘＋ 빠른 전환 추가’를 눌러 조합에 이름을 붙입니다. 이름이 겹치면 뒤에 (2)를 붙입니다. 항목 내용과 순서는 저장하지 않습니다.\n· 저장한 조합을 적용하면 저장 이후에 추가한 항목은 꺼집니다.\n· 연결 아이콘을 누르면 현재 채팅을 열 때 이 프롬프트와 조합이 함께 적용됩니다. 채팅마다 하나만 연결할 수 있습니다.\n· 조합은 프롬프트별로 저장됩니다. ✎로 덮어쓰거나 이름을 바꾸고 삭제할 수 있습니다.'],
    promptCopy: ['복사·이동·삭제', '항목 옆 ···에서 복사하거나 맨 위·아래로 옮기고 삭제할 수 있습니다.\n· ‘삭제’를 누르고 확인하면 항목이 영구 삭제됩니다. 되돌릴 수 없습니다. 실리태번 기본 항목은 삭제할 수 없습니다.\n· ‘복사’를 누르면 이름 끝에 ‘(복사)’가 붙은 사본이 바로 아래에 꺼진 상태로 추가됩니다. 채팅 기록이나 캐릭터 설명 같은 마커는 복사할 수 없습니다.'],
    layoutManager: ['메뉴 정리', '메뉴와 버튼의 순서를 바꾸거나 필요 없는 항목을 숨깁니다.\n· 확장 메뉴, 옵션 메뉴, 상단 바, 입력창 버튼, 메시지 메뉴와 확장 설정을 정리할 수 있습니다. 이 기능을 끄면 원래 배치로 돌아갑니다.\n· ≡를 끌거나 ≡를 누른 뒤 옮길 위치를 누릅니다.\n· 메시지 메뉴는 버튼을 모두 펼치거나 일부를 ··· 안에 넣을 수 있습니다. ‘묶기’에서 버튼마다 위치를 정합니다. 이 설정이 테마보다 우선합니다.'],
    wandGrid: ['확장 메뉴', '마법봉 메뉴에 아이콘만 한 줄에 두 개씩 표시합니다.\n· 아이콘을 길게 누르면 실행하지 않고 이름만 확인할 수 있습니다. 컴퓨터에서는 마우스를 올리면 이름이 보입니다.'],
    optionsGrid: ['옵션 메뉴', '☰ 메뉴에 아이콘만 한 줄에 두 개씩 표시합니다.\n· 아이콘을 길게 누르면 실행하지 않고 이름만 확인할 수 있습니다. 컴퓨터에서는 마우스를 올리면 이름이 보입니다.'],
    extensionLinks: ['확장 설정 바로가기', '자주 쓰는 확장 설정을 메뉴에서 바로 엽니다.\n· ‘항목 고르기’에서 확장마다 옵션 메뉴, 마법봉, 메시지 메뉴 중 어디에 표시할지 정합니다. 숨겨 둔 확장도 추가할 수 있습니다.\n· 이름 앞 아이콘을 눌러 모양을 바꿉니다. ‘기본’은 확장의 아이콘이나 이름 첫 글자를 사용합니다.\n· 처음 열릴 탭을 정하면 바로가기와 확장 패널 양쪽에 적용됩니다.\n· 바로가기 버튼에 추가하려면 ‘바로가기’ 탭에서 ‘메뉴 항목 추가’를 누릅니다.'],
    regexFolders: ['정규식 폴더', '정규식을 폴더로 묶으면 실행 순서도 바뀔 수 있습니다.\n· 정규식은 목록 순서대로 실행됩니다. 떨어져 있던 항목을 한 폴더에 모은 뒤에는 순서를 확인하세요.\n· 정규식 창에서 ‘폴더’를 눌러 폴더를 만듭니다. 정규식을 폴더 이름 위로 끌어 넣고, 꺼낼 때는 폴더 밖으로 끕니다.'],
    koFill: ['화면 한국어 번역 보완', '영어로 남은 메뉴를 번역하고 어색한 한국어 표현을 고칩니다.\n· 실리태번을 한국어로 쓸 때 버튼과 메뉴, 설정, 알림에 적용됩니다. 예를 들어 ‘스포일러 무료 모드’를 ‘스포일러 방지 모드’로 바꿉니다.\n· 샘플러 용어와 서비스·모델 이름 등은 영어로 유지합니다. 기능을 끈 뒤 새로고침하면 원래 문구로 돌아갑니다.'],
    hideSettingHints: ['설정 안내 문구 숨기기', '실리태번 설정 항목 아래의 흐린 설명을 숨깁니다.'],
    errorLog: ['오류 자세히 보기', '빨간 오류 알림의 돋보기를 누르면 오류 내용을 확인하고 복사할 수 있습니다.\n· 이전 오류를 접어 두면 현재 오류만 복사합니다. 펼치면 이전 오류도 함께 복사합니다.\n· 서버 응답과 화면 스크립트 오류, 오류 알림을 최근 30개까지 보관합니다. 새로고침하면 기록이 사라집니다.\n· 선택 사항인 서버 플러그인(server-plugin)을 설치하면 오류 아래에서 최근 서버 기록도 볼 수 있습니다.'],
    vertexProfileFix: ['Vertex AI 연결 오류 수정', '연결 프로필에서 빠진 Vertex AI 서비스 계정 정보를 보완합니다.\n· 번역이나 요약을 요청할 때 현재 Vertex AI 설정의 로그인 방식, 프로젝트와 지역 정보를 사용합니다.\n· 같은 방식으로 연결 프로필을 쓰는 다른 확장에도 적용됩니다.'],
    worldPicker: ['월드인포 검색·즐겨찾기', '월드인포를 이름으로 찾고 자주 쓰는 항목에 별을 표시합니다.\n· 월드인포 선택 칸을 누르면 목록 창이 열립니다. ★를 누른 항목은 ‘즐겨찾기’에 모입니다. 검색창 옆에서 기본 순이나 최근 본 순으로 정렬합니다.\n· 현재 캐릭터와 채팅, 페르소나에 연결된 항목과 모든 채팅에 적용되는 항목이 먼저 나옵니다.\n· 사진을 눌러 이름을 확인하고 ‘이동’을 누르면 해당 캐릭터로 이동합니다. 말풍선이 붙은 사진은 연결된 채팅으로 이동합니다.\n· 채팅 연결 정보는 이 기능을 켠 뒤 열어 본 채팅에만 표시됩니다. ‘연결된 캐릭터·채팅 보기’로 사진을 숨길 수 있습니다.'],
    entryTranslate: ['프롬프트·월드인포 번역', '프롬프트, 월드인포, 캐릭터·페르소나 설명을 한국어로 봅니다.\n· 답변을 생성할 때는 원문을 사용합니다. 번역할 글은 선택한 서비스로 전송되며 번역문은 서버에 저장됩니다. 같은 서버에 접속하면 다른 브라우저에서도 볼 수 있습니다.\n· 기본 번역은 구글 번역입니다. AI 번역은 연결할 API와 번역 프롬프트를 따로 지정할 수 있습니다.\n· 프롬프트 목록의 ✚ 옆이나 월드인포를 선택한 뒤 페이지 버튼 옆의 文A로 목록 전체를 번역합니다.\n· 항목이나 설명의 文A를 누르면 하나씩 번역합니다. 한국어가 섞인 글은 외국어 문장을 번역합니다. 프롬프트 편집 창과 월드인포에서는 이름만, 내용만 또는 둘 다 선택할 수 있습니다.\n· 번역 중인 버튼을 다시 누르면 멈춥니다. 여러 곳을 동시에 번역할 수 있습니다.\n· ⇄로 원문과 번역문을 전환합니다. 수정할 때는 원문으로 돌아갑니다. ⤢로 번역문을 크게 볼 수 있습니다.\n· 번역문만 보거나 줄마다 원문을 함께 표시할 수 있습니다. 설정이나 목록의 文A 메뉴에서 바꿉니다.\n· 다른 방식으로 번역하려면 지우개로 기존 번역을 삭제합니다. ‘사용하지 않는 번역 정리’는 원문이 바뀌거나 사라진 번역을 지웁니다.'],
});

/**
 * The settings window: categories, groups of rows in them, and rows. A row is one feature (its
 * key), or features of one kind put together: { id, name, icon, summary, parts: [[key, chip, icon]] },
 * each part with its own chip (switch) and help. Extra controls (selects, buttons) go under the
 * feature they belong to, by key.
 */
const CATEGORIES = Object.freeze([
    { title: '메시지', icon: 'fa-message', groups: [
        ['메시지 아래', ['footerSwipe', 'messageTop', 'swipeList']],
        ['편집·표시', [
            { id: 'messageMenu', name: '메시지 메뉴 버튼', icon: 'fa-ellipsis', summary: '메시지를 편집하지 않고 바로 삭제하거나 다시 그립니다.', parts: [['deleteButton', '삭제', 'fa-trash-can'], ['redrawButton', '다시 그리기', 'fa-arrows-rotate']] },
            'selectionTools',
        ]],
        ['자동 처리', ['replyAlerts', 'emptyReplyDelete', 'keepStatusPanels']],
    ] },
    { title: '채팅', icon: 'fa-comments', groups: [
        ['☰ 옵션 메뉴', [
            { id: 'optionMenu', name: '채팅에서 찾기·편집', icon: 'fa-bars', summary: '입력창 왼쪽 ☰에 검색과 편집 도구를 추가합니다.', parts: [['chatSearch', '찾기', 'fa-magnifying-glass'], ['chatReplace', '단어 바꾸기', 'fa-right-left'], ['rangeHide', '범위 숨기기', 'fa-eye-slash'], ['rangeDelete', '범위 삭제', 'fa-eraser']] },
            'rangeStepButtons',
            'messageTrash',
        ]],
        ['채팅 목록', [
            { id: 'chatHistory', name: '채팅 목록 도구', icon: 'fa-clock-rotate-left', summary: '채팅을 정렬하거나 여러 개를 한꺼번에 관리합니다.', parts: [['chatSort', '정렬', 'fa-arrow-down-wide-short'], ['chatQuickRename', '이름 바꾸기', 'fa-user-pen'], ['chatManage', '이동·일괄 편집', 'fa-list-check'], ['chatExportAll', '전체 내보내기·불러오기', 'fa-file-zipper'], ['backupView', '백업 보기', 'fa-box-archive']] },
            { id: 'chatNaming', name: '새 채팅·분기 이름', icon: 'fa-signature', summary: '새 채팅의 이름은 직접 정하고 분기 이름은 자동으로 붙입니다.', parts: [['newChatName', '새 채팅 이름 입력', 'fa-pen'], ['branchName', '분기에 원본 이름 넣기', 'fa-code-branch']] },
        ]],
    ] },
    { title: '시작·캐릭터', icon: 'fa-user', groups: [
        ['시작 화면', ['characterHome', 'welcomeRecent']],
        ['캐릭터 목록', ['chatPicker', 'charListTools']],
        ['프로필 사진', ['chatPhoto', 'hdAvatars']],
        ['페르소나', ['personaTools']],
    ] },
    { title: '입력창·QR', icon: 'fa-keyboard', groups: [
        ['입력창', ['hideInputPlaceholder']],
        ['빠른 답장(QR)', ['qrBar', 'qrSwipe']],
        ['QR 입력창', ['qrHistory', 'qrKeep']],
    ] },
    { title: '바로가기', icon: 'fa-bolt', groups: [
        ['', ['floatingPanel']],
    ] },
    { title: '프롬프트', icon: 'fa-file-lines', groups: [
        ['채팅 중 사용', ['sharedPrompts', 'noteSlots']],
        ['프롬프트 관리', ['presetFolders', 'presetReplace']],
        ['항목별 도구', [
            { id: 'promptList', name: '프롬프트 항목 관리', icon: 'fa-list-check', summary: '항목을 추가하거나 교체하고, 켜 둔 조합을 저장합니다.', parts: [['toggleSetChips', '빠른 전환', 'fa-toggle-on'], ['promptImport', '항목 가져오기', 'fa-file-import'], ['promptReplace', '항목 교체', 'fa-right-left'], ['promptCopy', '복사·이동·삭제', 'fa-ellipsis'], ['promptTapMove', '눌러서 이동', 'fa-hand-pointer']] },
        ]],
    ] },
    { title: '메뉴·화면', icon: 'fa-table-columns', groups: [
        ['메뉴 표시 방식', [
            'layoutManager',
            { id: 'menuGrids', name: '메뉴를 아이콘으로 보기', icon: 'fa-table-cells', summary: '메뉴 이름을 숨기고 한 줄에 아이콘 두 개씩 표시합니다.', parts: [['wandGrid', '확장 메뉴', 'fa-wand-magic-sparkles'], ['optionsGrid', '옵션 메뉴', 'fa-bars']] },
            'extensionLinks',
        ]],
        ['화면 표시', ['hideSettingHints', 'koFill']],
    ] },
    { title: '도구·번역', icon: 'fa-display', groups: [
        ['콘텐츠 번역', ['entryTranslate']],
        ['월드인포·정규식', ['worldPicker', 'regexFolders']],
        ['태번 헬퍼', ['runnerReplace']],
        ['오류', [
            { id: 'errors', name: '오류 확인·수정', icon: 'fa-triangle-exclamation', summary: '오류 기록을 보거나 Vertex AI 연결 설정을 보완합니다.', parts: [['errorLog', '오류 자세히 보기', 'fa-magnifying-glass'], ['vertexProfileFix', 'Vertex AI 연결 오류 수정', 'fa-cloud']] },
        ]],
    ] },
]);

/** The settings window's colours (style.css draws each by its id); dots: how the choice looks. */
const PALETTES = Object.freeze([
    { id: 'forest', name: '숲', dots: ['#2c6a4d', '#f1f2ec'] },
    { id: 'ocean', name: '바다', dots: ['#2a5d8f', '#eef2f6'] },
    { id: 'rose', name: '장미', dots: ['#a2445a', '#f6efef'] },
    { id: 'lavender', name: '라벤더', dots: ['#6a4fa3', '#f1f0f6'] },
    { id: 'night', name: '밤', dots: ['#2a2f35', '#7cc4a0'] },
    { id: 'theme', name: '테마', dots: ['var(--SmartThemeQuoteColor)', 'var(--SmartThemeBlurTintColor)'] },
]);

/** The first page: rows starred (☆ on each row), in the order they were starred. */
const FAVORITES_TITLE = '즐겨찾기';

/** Icons of rows that are one feature. */
const ICONS = Object.freeze({
    characterHome: 'fa-house',
    chatPhoto: 'fa-image-portrait',
    sharedPrompts: 'stqa_icon_cards',
    noteSlots: 'fa-book',
    runnerReplace: 'fa-code',
    footerSwipe: 'fa-left-right', messageTop: 'fa-arrow-up', replyAlerts: 'fa-bell', selectionTools: 'fa-i-cursor', swipeList: 'fa-layer-group', emptyReplyDelete: 'fa-rotate', keepStatusPanels: 'fa-wand-magic-sparkles',
    messageTrash: 'fa-trash-arrow-up', chatPicker: 'fa-list', welcomeRecent: 'fa-house', charListTools: 'fa-star', hdAvatars: 'fa-image',
    personaTools: 'fa-id-card', qrBar: 'fa-keyboard', qrHistory: 'fa-clock', qrKeep: 'fa-bookmark', qrSwipe: 'fa-repeat', hideInputPlaceholder: 'fa-i-cursor',
    floatingPanel: 'fa-bolt', rangeStepButtons: 'fa-arrows-up-down', presetFolders: 'fa-folder', presetReplace: 'fa-file-arrow-up', layoutManager: 'fa-sliders', extensionLinks: 'fa-link', regexFolders: 'fa-folder-tree',
    koFill: 'fa-language', entryTranslate: 'fa-language', hideSettingHints: 'fa-text-slash', worldPicker: 'fa-book-atlas',
});

/** Include previous feature and row names so existing searches still work. */
const TERMS = Object.freeze({
    characterHome: '홈 봇 불러오기 캐릭터 관리',
    chatPhoto: '프사 이미지 아바타',
    sharedPrompts: '공통 프롬프트 지시문 전역 토글 빠른',
    noteSlots: '작가 노트 author note 작가 노트 슬롯',
    runnerReplace: '스크립트 교체 태번헬퍼 Tavern Helper JS러너 태번 헬퍼 스크립트 교체',
    messageTrash: '복원 복구 되살리기',
    swipeList: '답변 후보 이전 답변 스와이프 목록',
    qrBar: '퀵리플라이 접기 QR바 정리',
    layoutManager: '메뉴 배치 순서 숨기기 메뉴 배치 바꾸기',
    chatSearch: '검색 대화 채팅에서 찾기',
    entryTranslate: '로어북 프롬프트·월드인포·설명 번역해서 보기',
    personaTools: '고정 페르소나 메모·연결 캐릭터·폴더',
    floatingPanel: '위로 아래로 맨위 맨아래 이동 숨기기 해제 포함 범위 삭제 지우기',
    footerSwipe: '스와이프 화살표',
    messageTop: '메시지 처음으로 가기 맨 위 첫 줄',
    replyAlerts: '답변 실패 알림 받기 실패 오류 백그라운드 알림함 토스트',
    deleteButton: '삭제 버튼 꺼내 두기',
    selectionTools: '드래그해서 수정·삭제',
    emptyReplyDelete: '빈 답변 자동 삭제·재생성',
    keepStatusPanels: '정규식 렌더링 픽스 HTML 태번 헬퍼',
    redrawButton: '메시지 다시 그리기 버튼',
    chatPicker: '캐릭터 누르면 채팅 목록부터',
    chatExportAll: '채팅 전체 내보내기·불러오기',
    chatSort: '채팅 목록 정렬',
    newChatName: '새 채팅 이름 정하기',
    branchName: '분기 이름에 원본 채팅 이름 넣기 분기에 원본 이름',
    chatManage: '채팅 이동·일괄 편집',
    chatQuickRename: '채팅 이름을 페르소나·캐릭터 이름으로',
    rangeDelete: '메시지 범위 삭제',
    rangeHide: '메시지 범위 숨기기',
    backupView: '채팅 백업 캐릭터별로 보기·불러오기',
    chatReplace: '채팅 단어 한꺼번에 바꾸기',
    welcomeRecent: '시작 화면에 최근 채팅 펼치기',
    charListTools: '목록에서 바로 즐겨찾기·태그',
    qrSwipe: 'QR 답변도 스와이프로 다시 만들기 퀵리플라이 빠른 답장',
    rangeStepButtons: '삭제·숨기기 중 이동 버튼',
    presetReplace: '프롬프트 교체 (새 버전으로 덮어쓰기)',
    presetFolders: '프롬프트 폴더·관리',
    promptImport: '다른 프롬프트에서 가져오기',
    promptReplace: '다른 프롬프트 항목으로 교체',
    promptTapMove: '☰ 눌러서 옮기기 ☰ 옮기기',
    toggleSetChips: '빠른 전환 (항목 켜기·끄기 저장)',
    promptCopy: '프롬프트 항목 메뉴 (···) ··· 메뉴',
    wandGrid: '확장 메뉴를 아이콘으로 확장 메뉴(마법봉)',
    optionsGrid: '옵션 메뉴를 아이콘으로 옵션 메뉴(☰)',
    koFill: 'ST 한국어 번역 채우기·고치기 실리태번 한글화',
    hideSettingHints: 'ST 설정 설명 글씨 숨기기',
    errorLog: '오류 알림 자세히 보기',
    vertexProfileFix: '연결 프로필 버텍스(서비스 계정) 오류 픽스 버텍스 프로필 픽스 버텍스 AI',
    worldPicker: '월드인포 목록 창 로어북',
    optionMenu: '옵션 메뉴 항목',
    chatHistory: '채팅 목록 창 버튼',
    promptList: '프롬프트 항목 목록 버튼',
    menuGrids: '메뉴를 아이콘으로',
    errors: '오류 도구',
    qrHistory: '퀵리플라이 빠른 답장',
    qrKeep: '퀵리플라이 빠른 답장',
});

function saveSettings() {
    SillyTavern.getContext().saveSettingsDebounced();
}

/** Re-applies every feature (after one or the whole extension was switched). */
const APPLIERS = [
    applyDeleteButtonSetting, applyMessageToolSettings, refreshQrMessage, applyFloatingSettings, applyQrPreset,
    applyDisplayTweaks, applyLayoutSettings, () => Object.keys(FOLDER_AREAS).forEach(applyFolders), applyFolderButtons, applyPresetReplace,
    applyCharacterHome, applyChatPhoto, applyWritingSlots, applyPromptSwitch, applyRunnerReplace,
    applyToggleSets, applyPromptCopy, applyRangeDelete, applyNameSettings, applyCharListTools, applyChatExport,
    applyChatName, applyChatReplace, applyChatSearch, applyChatSort, applyChatManage, applyMessageTrash, applySwipeList,
    applyReplyAlerts, applyBackupView, applyEntryTranslate, applyExtensionLinks, applyWorldPicker, applyPersonaTools, applyKoFill,
];

/** Every feature made to follow its setting (one failing doesn't stop the others). */
function applyAll() {
    for (const apply of APPLIERS) {
        try {
            apply();
        } catch (error) {
            console.error(`[${MODULE}] Applying settings failed`, error);
        }
    }
}

/** Where each feature shows up (or 자동: it works by itself). */
const WHERE = Object.freeze({
    characterHome: '시작 화면',
    chatPhoto: '메시지 옆 캐릭터 사진',
    sharedPrompts: '바로가기·입력창·마법봉 메뉴',
    noteSlots: '작가 노트 창',
    runnerReplace: '태번 헬퍼 → 스크립트 → ···',
    deleteButton: '메시지 연필 옆',
    footerSwipe: '마지막 답변 아래',
    messageTop: '메시지 아래',
    replyAlerts: '입력창 위 종 아이콘',
    swipeList: '답변 번호',
    selectionTools: '메시지에서 글 선택',
    emptyReplyDelete: '자동',
    keepStatusPanels: '태번 헬퍼 · 자동',
    redrawButton: '메시지 메뉴',
    chatPicker: '캐릭터 홈·캐릭터 목록·즐겨찾기',
    chatExportAll: '기본 채팅 목록',
    chatSort: '기본 채팅 목록·편의성 모음 채팅 목록',
    chatQuickRename: '채팅 목록 창',
    chatManage: '기본 채팅 목록',
    newChatName: '새 채팅 시작 창',
    branchName: '메시지 → 분기 만들기',
    rangeDelete: '☰ 옵션 메뉴',
    rangeHide: '☰ 옵션 메뉴',
    messageTrash: '☰ 옵션 메뉴',
    backupView: '채팅 목록 창 › Backups',
    chatReplace: '☰ 옵션 메뉴',
    chatSearch: '☰ 옵션 메뉴',
    welcomeRecent: '기본 시작 화면',
    charListTools: '캐릭터 목록',
    personaTools: '페르소나 관리 창',
    worldPicker: '월드인포 선택 칸',
    hdAvatars: '자동',
    floatingPanel: '입력창 위·화면에 띄우기',
    qrBar: '입력창 위',
    qrHistory: 'QR 입력창',
    qrKeep: 'QR 입력창',
    qrSwipe: 'QR로 만든 메시지',
    hideInputPlaceholder: '입력창',
    presetFolders: '프롬프트 선택 칸',
    presetReplace: '프롬프트 관리 창 · 프롬프트 선택 칸 옆',
    toggleSetChips: '프롬프트 목록 위',
    promptCopy: '프롬프트 항목 ···',
    promptImport: '프롬프트 목록 ✚ 옆',
    promptReplace: '프롬프트 항목 ···',
    rangeStepButtons: '☰ → 메시지 범위 삭제·숨기기',
    promptTapMove: '프롬프트 항목 ☰',
    entryTranslate: '프롬프트·월드인포·캐릭터·페르소나의 文A',
    layoutManager: '메뉴 정리 창',
    extensionLinks: '☰ · 마법봉 · 메시지 메뉴',
    wandGrid: '마법봉',
    optionsGrid: '☰ 옵션 메뉴',
    regexFolders: '정규식 창 › 폴더',
    koFill: '자동',
    hideSettingHints: '자동',
    errorLog: '빨간 오류 알림',
    vertexProfileFix: '자동',
});

/** A description's first sentence (shown under the name). */
function firstSentence(text) {
    const firstLine = text.split('\n')[0];
    const end = firstLine.search(/다\.(\s|$)/);
    return end === -1 ? firstLine : firstLine.slice(0, end + 2);
}

// Text a feature is found by (its name, description, place and tab), without spaces
const searchable = text => text.toLowerCase().replace(/\s+/g, '');

/** A description as the help shows it: its sentences, then its "· " points as a list. */
function helpText(description) {
    const box = document.createDocumentFragment();
    const lines = description.split('\n').map(line => line.trim()).filter(Boolean);
    for (const line of lines.filter(line => !line.startsWith('·'))) {
        const paragraph = document.createElement('p');
        paragraph.textContent = line;
        box.append(paragraph);
    }
    const points = lines.filter(line => line.startsWith('·'));
    if (points.length) {
        const list = document.createElement('ul');
        for (const point of points) {
            const item = document.createElement('li');
            item.textContent = point.slice(1).trim();
            list.append(item);
        }
        box.append(list);
    }
    return box;
}

function whereLine(key) {
    const line = document.createElement('div');
    line.className = 'stqa_set_where';
    line.innerHTML = '<i class="fa-solid fa-location-dot"></i><span></span>';
    line.querySelector('span').textContent = WHERE[key] ?? '';
    line.hidden = !WHERE[key];
    return line;
}

/** A row's place: its features' places, each said once. */
function placeOf(keys) {
    return [...new Set(keys.flatMap(key => (WHERE[key] ?? '').split(/\s*[,·]\s*/)).filter(Boolean))].join(' · ');
}

/**
 * One row of the settings window: a feature with its switch, or features of one kind (parts)
 * with a chip each. Its settings show under it while it is on; its help folds under 도움말.
 */
function featureRow(item, category, group) {
    const settings = getSettings();
    const single = typeof item === 'string';
    const keys = single ? [item] : item.parts.map(([key]) => key);
    const name = single ? FEATURES[item][0] : item.name;
    const row = document.createElement('div');
    row.className = 'stqa_set_row';
    row.dataset.category = category;
    row.dataset.id = single ? item : item.id;
    row.innerHTML = `
        <div class="stqa_set_main">
            <span class="stqa_set_icon"><i class="fa-solid"></i></span>
            <div class="stqa_set_text">
                <div class="stqa_set_name"><b></b><b class="stqa_set_name_end"><b></b><span class="stqa_set_fav" role="button" tabindex="0" title="즐겨찾기"><i class="fa-regular fa-star"></i></span></b><span class="stqa_set_cat" hidden></span></div>
                <div class="stqa_set_sum stqa_set_helpbtn" role="button" tabindex="0" aria-expanded="false" title="도움말"><span></span><span class="stqa_set_name_end"><span></span><span class="stqa_set_chev"></span></span></div>
            </div>
        </div>
        <div class="stqa_set_opts"></div>
        <div class="stqa_set_help" hidden></div>`;
    // ☆ right after the name; the line under it opens the help (⌄ at its end)
    row.querySelector('.stqa_set_icon i').classList.add(single ? ICONS[item] ?? 'fa-circle' : item.icon);
    // (The last word and ☆ never part at a line's end; b, not span: some themes thin every span)
    const words = name.split(' ');
    const last = words.pop();
    row.querySelector('.stqa_set_name > b').textContent = words.length ? `${words.join(' ')} ` : '';
    row.querySelector('.stqa_set_name_end > b').textContent = last;
    // (Its ⌄ stays with the last word too)
    const summary = single ? firstSentence(FEATURES[item][1]) : item.summary;
    const sumWords = summary.split(' ');
    const sumLast = sumWords.pop();
    row.querySelector('.stqa_set_sum > span').textContent = sumWords.length ? `${sumWords.join(' ')} ` : '';
    row.querySelector('.stqa_set_sum .stqa_set_name_end > span').textContent = sumLast;
    const place = placeOf(keys);
    if (single) {
        const toggle = document.createElement('label');
        toggle.className = 'stqa_set_switch';
        toggle.innerHTML = `<input type="checkbox" data-setting="${item}">`;
        toggle.querySelector('input').checked = settings[item] !== false;
        toggle.title = name;
        row.querySelector('.stqa_set_main').append(toggle);
    } else {
        const chips = document.createElement('div');
        chips.className = 'stqa_set_chips';
        for (const [key, label, icon] of item.parts) {
            const chip = document.createElement('label');
            chip.className = 'stqa_set_chip';
            chip.dataset.key = key;
            chip.innerHTML = `<input type="checkbox" data-setting="${key}"><i class="fa-solid ${icon}"></i><span></span>`;
            chip.querySelector('span').textContent = label;
            chip.querySelector('input').checked = settings[key] !== false;
            chips.append(chip);
        }
        row.querySelector('.stqa_set_main').after(chips);
    }
    // Each feature's own settings, shown while it is on (features of a row: under their name)
    const options = row.querySelector('.stqa_set_opts');
    for (const key of keys) {
        const extra = extrasFor(key);
        if (!extra.childNodes.length) {
            continue;
        }
        const box = document.createElement('div');
        box.className = 'stqa_set_opt';
        box.dataset.for = key;
        if (!single) {
            // Its name and its settings on one line
            const [, label] = item.parts.find(([part]) => part === key);
            const title = document.createElement('span');
            title.className = 'stqa_set_opt_title';
            title.textContent = label;
            box.classList.add('stqa_set_opt_part');
            box.append(title);
        }
        box.append(extra);
        options.append(box);
    }
    // The summary stays visible. For grouped controls, keep help separate from the switches.
    const help = row.querySelector('.stqa_set_help');
    if (single) {
        help.append(whereLine(item), helpText(FEATURES[item][1].slice(summary.length)));
    } else {
        for (const [key, label, icon] of item.parts) {
            const part = document.createElement('details');
            part.className = 'stqa_set_part';
            part.dataset.key = key;
            const title = document.createElement('summary');
            title.className = 'stqa_set_part_title';
            title.innerHTML = `<i class="fa-solid ${icon}"></i><span></span><span class="stqa_set_chev"></span>`;
            title.querySelector('span').textContent = label;
            part.append(title, whereLine(key), helpText(FEATURES[key][1]));
            help.append(part);
        }
    }
    const helpButton = row.querySelector('.stqa_set_helpbtn');
    const toggleHelp = () => {
        help.hidden = !help.hidden;
        helpButton.setAttribute('aria-expanded', String(!help.hidden));
        delete row.dataset.autoHelp;
    };
    helpButton.addEventListener('click', toggleHelp);
    row.querySelector('.stqa_set_name').addEventListener('click', event => {
        if (!event.target.closest('.stqa_set_fav')) {
            toggleHelp();
        }
    });
    helpButton.addEventListener('keydown', event => (event.key === 'Enter' || event.key === ' ') && (event.preventDefault(), toggleHelp()));
    row.dataset.search = searchable([name, summary, place, category, group, single ? '' : TERMS[item.id] ?? '',
        ...(single ? [] : item.parts.map(([, label]) => label)),
        ...keys.flatMap(key => [FEATURES[key][0], FEATURES[key][1], WHERE[key] ?? '', TERMS[key] ?? ''])].join(' '));
    row.stqaKeys = keys;
    // Each chip's own words, so a search can point at the chip it found
    row.stqaPartSearch = single ? null : Object.fromEntries(item.parts.map(([key, label]) => [key,
        searchable([label, FEATURES[key][0], FEATURES[key][1], WHERE[key] ?? '', TERMS[key] ?? ''].join(' '))]));
    row.stqaOwnSearch = searchable([name, summary].join(' '));
    syncRow(row);
    return row;
}

/** A row dims when all its features are off; a feature's settings show only while it is on. */
function syncRow(row) {
    const settings = getSettings();
    row.classList.toggle('stqa_set_off', row.stqaKeys.every(key => settings[key] === false));
    row.querySelectorAll('.stqa_set_opt').forEach(box => (box.hidden = settings[box.dataset.for] === false));
    row.querySelector('.stqa_set_opts').hidden = ![...row.querySelectorAll('.stqa_set_opt')].some(box => !box.hidden);
}

function panelButton(icon, text, onClick) {
    const button = document.createElement('div');
    button.className = 'menu_button stqa_panel_button';
    button.innerHTML = `<i class="fa-solid ${icon}"></i><span></span>`;
    button.querySelector('span').textContent = text;
    button.addEventListener('click', onClick);
    return button;
}

/** Long-press a chip, then drag it among the others to move it; a short tap still ticks it. */
function enableChipOrdering(chips, onReorder) {
    // The tap that ends a drag must not tick the chip it lands on
    let quietUntil = 0;
    chips.addEventListener('click', (event) => {
        if (Date.now() < quietUntil) {
            event.preventDefault();
            event.stopPropagation();
        }
    }, true);
    chips.addEventListener('contextmenu', event => event.preventDefault());
    chips.addEventListener('pointerdown', (event) => {
        const chip = event.target.closest('.stqa_chip');
        // (A second finger starts no drag of its own)
        if (!chip || !event.isPrimary) {
            return;
        }
        const start = { x: event.clientX, y: event.clientY };
        let dragging = false;
        const timer = setTimeout(() => {
            dragging = true;
            chip.classList.add('stqa_dragging');
            navigator.vibrate?.(15);
        }, CHIP_HOLD_MS);
        const onMove = (moveEvent) => {
            if (!dragging) {
                // Moving before the hold is a scroll
                if (Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) > CHIP_TOLERANCE) {
                    end();
                }
                return;
            }
            const other = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest('.stqa_chip');
            if (other && other !== chip && other.parentElement === chips) {
                const box = other.getBoundingClientRect();
                moveEvent.clientX > box.left + box.width / 2 ? other.after(chip) : other.before(chip);
            }
        };
        // While dragging the window must not scroll under the finger
        const onTouchMove = touchEvent => dragging && touchEvent.preventDefault();
        const end = () => {
            clearTimeout(timer);
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', end);
            document.removeEventListener('pointercancel', end);
            document.removeEventListener('touchmove', onTouchMove);
            if (dragging) {
                chip.classList.remove('stqa_dragging');
                quietUntil = Date.now() + 400;
                onReorder([...chips.querySelectorAll('input')].map(input => input.dataset.floatingButton));
            }
        };
        document.addEventListener('pointermove', onMove);
        document.addEventListener('pointerup', end);
        document.addEventListener('pointercancel', end);
        document.addEventListener('touchmove', onTouchMove, { passive: false });
    });
}

/**
 * Translator: Google, or an AI. For the AI, the API (the one in use, or a saved connection
 * profile's) and the prompt are set apart: a profile lends only its API, never its preset.
 */
function translatorControls(settings) {
    const box = document.createElement('div');
    box.className = 'stqa_translator';
    const profiles = SillyTavern.getContext().extensionSettings.connectionManager?.profiles ?? [];
    const methods = [
        { value: 'google', label: '번역 방식: 구글 번역 (기본)' },
        { value: 'ai', label: '번역 방식: AI' },
    ];
    // Which API the AI translation goes to; the prompt below is chosen on its own
    const connections = [
        { value: '', label: 'AI 연결: 지금 쓰고 있는 API' },
        ...profiles.map(profile => ({ value: profile.id, label: `AI 연결: ${profile.name} (연결 프로필)` })),
    ];
    const ai = document.createElement('div');
    ai.className = 'stqa_translator_ai';
    const prompt = document.createElement('div');
    prompt.className = 'stqa_translator_prompt';
    prompt.innerHTML = '<small>번역 프롬프트: {{text}} 자리에 번역할 글이 들어갑니다.</small><textarea class="text_pole" rows="5"></textarea><div class="menu_button stqa_panel_button"><i class="fa-solid fa-rotate-left"></i><span>기본 프롬프트로 되돌리기</span></div>';
    const area = prompt.querySelector('textarea');
    area.value = settings.translatePrompt || DEFAULT_TRANSLATE_PROMPT;
    area.addEventListener('input', () => {
        settings.translatePrompt = area.value.trim() === DEFAULT_TRANSLATE_PROMPT ? '' : area.value;
        saveSettings();
    });
    prompt.querySelector('.menu_button').addEventListener('click', () => {
        area.value = DEFAULT_TRANSLATE_PROMPT;
        settings.translatePrompt = '';
        saveSettings();
    });
    ai.append(createInlineSelect({
        options: connections,
        // A profile deleted since: shown as the API in use
        value: connections.some(option => option.value === settings.translateProfile) ? settings.translateProfile : '',
        onChange: (value) => {
            settings.translateProfile = value;
            saveSettings();
        },
    }), prompt);
    ai.hidden = settings.translateEngine !== 'ai';
    box.append(createInlineSelect({
        options: methods,
        value: settings.translateEngine === 'ai' ? 'ai' : 'google',
        onChange: (value) => {
            settings.translateEngine = value;
            ai.hidden = value !== 'ai';
            saveSettings();
        },
    }), ai);
    return box;
}

// What can take an icon of a set, by its name there, with the icon it has of its own
const DRAWN_BUTTONS = Object.freeze([
    ['top', 'fa-angles-up', '맨 위로'], ['up', 'fa-angle-up', '한 메시지 위로'], ['jump', 'fa-hashtag', '번호로 이동'],
    ['down', 'fa-angle-down', '한 메시지 아래로'], ['bottom', 'fa-angles-down', '맨 아래로'], ['hide', 'fa-comment-slash', '메시지 숨기기·삭제'],
    ['names', 'fa-id-badge', '이름 바꾸기'], ['trash', 'fa-trash-can', '마지막 메시지 삭제'], ['swap', 'stqa_icon_cards', '프롬프트 스위치'], ['more', 'fa-ellipsis', '접기 (···)'],
]);
const SAMPLES = Object.freeze(['up', 'hide', 'trash', 'swap']);

/** The icons' settings, folded into one line: a set for all, or another one for a single button. */
function iconSetPicker(settings) {
    const root = document.createElement('div');
    root.className = 'stqa_icon_picker';
    root.innerHTML = `
        <div class="stqa_icon_line interactable" role="button" tabindex="0" aria-expanded="false"><span>아이콘</span><b></b><div></div><i class="fa-solid fa-chevron-down"></i></div>
        <div class="stqa_icon_body" hidden><div class="stqa_icon_targets"></div><div class="stqa_icon_sets"></div></div>`;
    const line = root.querySelector('.stqa_icon_line');
    const body = root.querySelector('.stqa_icon_body');
    const targets = root.querySelector('.stqa_icon_targets');
    const sets = root.querySelector('.stqa_icon_sets');
    let target = null;
    const iconOf = (name, set) => {
        const icon = document.createElement('i');
        icon.className = `fa-solid ${DRAWN_BUTTONS.find(([key]) => key === name)[1]}`;
        dressIcon(icon, name, set);
        return icon;
    };
    const tapped = (element, label, chosen, onTap) => {
        element.classList.add('interactable');
        element.tabIndex = 0;
        element.title = label;
        element.setAttribute('role', 'radio');
        element.setAttribute('aria-checked', String(chosen));
        element.addEventListener('click', onTap);
        return element;
    };
    const draw = () => {
        const picks = settings.shortcutIconPicks ??= {};
        const mixed = Object.keys(picks).length > 0;
        line.querySelector('b').textContent = mixed ? '섞어 쓰기' : ICON_SETS.find(set => set.value === settings.shortcutIcons)?.label ?? '';
        line.querySelector('div').replaceChildren(...SAMPLES.map(name => iconOf(name, setOf(name))));
        // (Folded: the pictures in it are not loaded until it is opened)
        if (body.hidden) {
            return;
        }
        const all = document.createElement('span');
        all.textContent = '전체';
        targets.replaceChildren(
            tapped(all, '전체', !target, () => { target = null; draw(); }),
            ...DRAWN_BUTTONS.map(([name, , label]) => {
                const button = document.createElement('span');
                button.append(iconOf(name, setOf(name)));
                return tapped(button, label, target === name, () => { target = name; draw(); });
            }),
        );
        const chosen = target ? setOf(target) : mixed ? null : settings.shortcutIcons;
        sets.classList.toggle('stqa_icon_single', Boolean(target));
        sets.replaceChildren(...ICON_SETS.map(({ value, label }) => {
            const tile = document.createElement('div');
            tile.className = 'stqa_icon_set';
            const icons = document.createElement('div');
            icons.append(...(target ? [target] : SAMPLES).map(name => iconOf(name, value)));
            const name = document.createElement('span');
            name.textContent = label;
            tile.append(icons, name);
            return tapped(tile, label, value === chosen, () => {
                if (!target) {
                    settings.shortcutIcons = value;
                    settings.shortcutIconPicks = {};
                } else if (value === settings.shortcutIcons) {
                    delete settings.shortcutIconPicks[target];
                } else {
                    settings.shortcutIconPicks[target] = value;
                }
                saveSettings();
                draw();
                applyFloatingSettings();
                applyPromptSwitch();
            });
        }));
    };
    line.addEventListener('click', () => {
        body.hidden = !body.hidden;
        line.setAttribute('aria-expanded', String(!body.hidden));
        body.hidden || draw();
    });
    draw();
    return root;
}

/** Looks of a button (`looks`, `sample` of one), folded into one line showing the one chosen (`now`). */
function lookPicker({ looks, sample, now, pick }) {
    const root = document.createElement('div');
    root.className = 'stqa_icon_picker stqa_look_picker';
    root.innerHTML = `
        <div class="stqa_icon_line interactable" role="button" tabindex="0" aria-expanded="false"><span>모양</span><b></b><div></div><i class="fa-solid fa-chevron-down"></i></div>
        <div class="stqa_icon_body" hidden><div class="stqa_icon_sets" role="radiogroup"></div></div>`;
    const line = root.querySelector('.stqa_icon_line');
    const body = root.querySelector('.stqa_icon_body');
    const tiles = looks.map(({ value, label }) => {
        const tile = document.createElement('div');
        tile.className = 'stqa_icon_set interactable';
        tile.tabIndex = 0;
        tile.setAttribute('role', 'radio');
        const shown = document.createElement('div');
        shown.append(sample(value));
        const name = document.createElement('span');
        name.textContent = label;
        tile.append(shown, name);
        tile.addEventListener('click', () => {
            pick(value);
            draw();
        });
        return tile;
    });
    root.querySelector('.stqa_icon_sets').append(...tiles);
    const draw = () => {
        const look = now();
        line.querySelector('b').textContent = looks.find(({ value }) => value === look).label;
        line.querySelector('div').replaceChildren(sample(look));
        tiles.forEach((tile, index) => tile.setAttribute('aria-checked', String(looks[index].value === look)));
    };
    // (Samples that go with another button's look: drawn anew as they are opened)
    const redraw = () => tiles.forEach((tile, index) => tile.firstElementChild.replaceChildren(sample(looks[index].value)));
    line.addEventListener('click', () => {
        body.hidden = !body.hidden;
        line.setAttribute('aria-expanded', String(!body.hidden));
        redraw();
    });
    draw();
    root.addEventListener('stqa-look', () => {
        draw();
        redraw();
    });
    return root;
}

/** Controls that belong to a feature: shown under it. */
function extrasFor(key) {
    const settings = getSettings();
    const extra = document.createDocumentFragment();
    const select = (options, value, onChange) => extra.append(createInlineSelect({ options, value, onChange }));
    if (key === 'selectionTools') {
        select(TOOLBAR_POSITIONS, settings.selectionToolbarPosition, (value) => {
            settings.selectionToolbarPosition = value;
            saveSettings();
        });
    } else if (key === 'footerSwipe') {
        const apply = () => {
            saveSettings();
            applyMessageToolSettings();
            applyReplyAlerts();
        };
        const place = createInlineSelect({ options: FOOTER_POSITIONS, value: settings.footerSwipePos, onChange: (value) => {
            settings.footerSwipePos = value;
            apply();
        } });
        // (양끝 takes the whole line: nowhere else to put it)
        const showPlace = () => (place.hidden = footerLook() === 'wide');
        extra.append(lookPicker({ looks: FOOTER_LOOKS, sample: footerSample, now: footerLook, pick: (value) => {
            settings.footerSwipeLook = value;
            showPlace();
            apply();
            // (The button beside it may go with this look)
            document.querySelectorAll('.stqa_look_picker').forEach(one => one.dispatchEvent(new CustomEvent('stqa-look')));
        } }), place);
        showPlace();
    } else if (key === 'messageTop') {
        const apply = () => {
            saveSettings();
            applyMessageToolSettings();
            applyReplyAlerts();
        };
        extra.append(lookPicker({ looks: TOP_LOOKS, sample: topSample, now: topLook, pick: (value) => {
            settings.messageTopLook = value;
            apply();
        } }), createInlineSelect({ options: FOOTER_POSITIONS, value: settings.messageTopPos, onChange: (value) => {
            settings.messageTopPos = value;
            apply();
        } }));
    } else if (key === 'replyAlerts') {
        const apply = () => {
            saveSettings();
            applyReplyAlerts();
        };
        select(ALERT_COUNTS.map(count => ({ value: String(count), label: `최대 ${count}개 보관` })), String(settings.replyAlertMax), (value) => {
            settings.replyAlertMax = Number(value);
            apply();
        });
        // The size and the icon, with it beside them as it is on the screen (in the page's colours)
        const look = document.createElement('div');
        look.className = 'stqa_alert_look_row';
        look.innerHTML = '<div></div><div class="stqa_alert_preview" title="미리보기"><div class="stqa_alerts_icon stqa_alerts_new"><b>!</b></div></div>';
        const sample = look.querySelector('.stqa_alerts_icon');
        const showSample = () => {
            sample.parentElement.style.setProperty('--stqa-alert', `${settings.replyAlertSize}px`);
            drawAlertIcon(sample, settings.replyAlertIcon);
        };
        const changed = () => {
            apply();
            showSample();
        };
        const size = document.createElement('label');
        size.className = 'stqa_alert_size';
        size.innerHTML = '<span>아이콘 크기</span><input type="range">';
        const slider = size.querySelector('input');
        Object.assign(slider, { min: ALERT_SIZES.min, max: ALERT_SIZES.max, step: 1, value: settings.replyAlertSize });
        slider.addEventListener('input', () => {
            settings.replyAlertSize = Number(slider.value);
            changed();
        });
        look.firstElementChild.append(size, panelButton('fa-icons', '아이콘 바꾸기', () => pickAlertIcon(changed)));
        extra.append(look);
        showSample();
        if (settings.replyAlertSpot) {
            const back = panelButton('fa-rotate-left', '원래 자리로', () => {
                settings.replyAlertSpot = null;
                apply();
                back.remove();
            });
            look.firstElementChild.append(back);
        }
    } else if (key === 'hideInputPlaceholder') {
        const text = document.createElement('input');
        text.type = 'text';
        text.className = 'text_pole';
        text.placeholder = '입력창에 보일 문구';
        text.value = settings.inputPlaceholderText;
        text.addEventListener('input', () => {
            settings.inputPlaceholderText = text.value;
            saveSettings();
            syncPlaceholder();
        });
        const showText = () => (text.hidden = settings.inputPlaceholderMode !== 'text');
        select(PLACEHOLDER_MODES, settings.inputPlaceholderMode === 'text' ? 'text' : 'hide', (value) => {
            settings.inputPlaceholderMode = value;
            saveSettings();
            syncPlaceholder();
            showText();
        });
        extra.append(text);
        showText();
    } else if (key === 'emptyReplyDelete') {
        // 지우기만 / 다시 생성만 / 지우고 다시 생성, and for the last two: 다시 생성 [n]번
        const label = document.createElement('label');
        label.className = 'stqa_retry_count';
        label.innerHTML = '<i class="fa-solid fa-rotate-right"></i><input type="number" class="text_pole" inputmode="numeric"><span>번</span>';
        label.title = '다시 생성 횟수';
        const input = label.querySelector('input');
        const count = () => Math.min(MAX_RETRIES, Math.max(1, Math.floor(Number(settings.emptyReplyRetries)) || 1));
        Object.assign(input, { min: 1, max: MAX_RETRIES, step: 1, value: String(count()) });
        // Errors after which it is generated again too (no message was made): each a switch
        const kinds = document.createElement('div');
        kinds.className = 'stqa_retry_kinds';
        kinds.innerHTML = '<small>이런 오류에도 다시 생성</small><div class="stqa_chips"></div>';
        for (const [setting, icon, text] of EMPTY_RETRY_KINDS) {
            const chip = document.createElement('label');
            chip.className = 'stqa_chip';
            chip.innerHTML = `<input type="checkbox" data-retry-kind="${setting}"><i class="fa-solid ${icon}"></i><span>${text}</span>`;
            chip.querySelector('input').checked = retryKindOn(setting);
            kinds.querySelector('.stqa_chips').append(chip);
        }
        const showCount = mode => (label.hidden = kinds.hidden = mode === 'delete');
        select(EMPTY_REPLY_MODES, emptyReplyMode(), (value) => {
            settings.emptyReplyMode = value;
            // Generating again needs a number of times (at least once)
            if (value !== 'delete') {
                settings.emptyReplyRetries = count();
                input.value = String(settings.emptyReplyRetries);
            }
            showCount(value);
            saveSettings();
        });
        input.addEventListener('change', () => {
            settings.emptyReplyRetries = Math.min(MAX_RETRIES, Math.max(1, Math.floor(Number(input.value)) || 1));
            input.value = String(settings.emptyReplyRetries);
            saveSettings();
        });
        showCount(emptyReplyMode());
        extra.append(label, kinds);    } else if (key === 'entryTranslate') {
        // Where it works: each place a switch of its own
        const chips = document.createElement('div');
        chips.className = 'stqa_chips';
        for (const [setting, icon, label] of [['entryTranslatePrompts', 'fa-list-check', '프롬프트'], ['entryTranslateWorld', 'fa-book-atlas', '월드인포'], ['entryTranslateCharacter', 'fa-user', '캐릭터 설명'], ['entryTranslatePersona', 'fa-id-card', '페르소나 설명']]) {
            const chip = document.createElement('label');
            chip.className = 'stqa_chip';
            chip.innerHTML = `<input type="checkbox" data-setting="${setting}"><i class="fa-solid ${icon}"></i><span>${label}</span>`;
            chip.querySelector('input').checked = settings[setting] !== false;
            chips.append(chip);
        }
        extra.append(chips);
        select([
            { value: 'alone', label: '보는 방식: 번역문만' },
            { value: 'both', label: '보는 방식: 번역문 + 원문' },
        ], settings.translationBoth === true ? 'both' : 'alone', (value) => {
            settings.translationBoth = value === 'both';
            saveSettings();
            applyEntryTranslate();
        });
        extra.append(translatorControls(settings));
    } else if (key === 'worldPicker') {
        // What a row shows besides the name
        const chips = document.createElement('div');
        chips.className = 'stqa_chips';
        const chip = document.createElement('label');
        chip.className = 'stqa_chip';
        chip.innerHTML = '<input type="checkbox" data-setting="worldLinksShown"><i class="fa-solid fa-user-group"></i><span>연결된 캐릭터·채팅 보기</span>';
        chip.querySelector('input').checked = settings.worldLinksShown !== false;
        chips.append(chip);
        extra.append(chips);
    } else if (key === 'qrHistory') {
        select([
            { value: '3+2', label: '최근 입력: 전체 3개 + 이 채팅 2개' },
            { value: '2+1', label: '최근 입력: 전체 2개 + 이 채팅 1개' },
            { value: '3+0', label: '최근 입력: 전체 3개만' },
        ], ['3+2', '2+1', '3+0'].includes(settings.qrRecentShape) ? settings.qrRecentShape : '3+2', (value) => {
            settings.qrRecentShape = value;
            saveSettings();
        });
    } else if (key === 'sharedPrompts') {
        select(SWITCH_PLACES, SWITCH_PLACES.some(({ value }) => value === settings.sharedPlace) ? settings.sharedPlace : 'shortcut', (value) => {
            settings.sharedPlace = value;
            saveSettings();
            applyPromptSwitch();
            applyFloatingSettings();
        });
    } else if (key === 'qrBar') {
        select(QR_MODES, settings.qrMode, (value) => {
            settings.qrMode = value;
            saveSettings();
            applyQrPreset();
        });
    } else if (key === 'floatingPanel') {
        select(FLOATING_LAYOUTS, settings.floatingLayout, (value) => {
            settings.floatingLayout = value;
            saveSettings();
            applyFloatingSettings();
        });
        extra.append(iconSetPicker(settings));
        const chips = document.createElement('div');
        chips.className = 'stqa_chips';
        // Menu items' names and icons come from other extensions: set as text and classes, not markup
        const renderChips = () => {
            // (The prompt switch's button is listed only while it has its place among the shortcuts)
            chips.replaceChildren(...orderedFloatingButtons().filter(({ key: button }) => button !== 'sharedPrompts' || switchInShortcuts()).map(({ key: button, icon, label }) => {
                const chip = document.createElement('label');
                chip.className = 'stqa_chip';
                chip.title = label;
                chip.innerHTML = '<input type="checkbox"><i></i><span></span>';
                chip.querySelector('input').dataset.floatingButton = button;
                chip.querySelector('input').checked = settings.floatingButtons?.[button] !== false;
                chip.querySelector('i').className = /\bfa-(solid|regular|brands|light|thin|duotone)\b|\bfa[srb]\b/.test(icon) ? icon : `fa-solid ${icon}`;
                chip.querySelector('span').textContent = label;
                return chip;
            }));
        };
        renderChips();
        enableChipOrdering(chips, (keys) => {
            settings.floatingOrder = keys;
            saveSettings();
            applyFloatingSettings();
        });
        extra.append(chips, panelButton('fa-plus', '메뉴 항목 추가', async () => {
            if (await pickMenuItems()) {
                renderChips();
            }
        }));
    } else if (key === 'messageTrash') {
        // 30 choices: the device's own option popup rather than a list unfolding in the window
        const days = document.createElement('select');
        days.className = 'text_pole stqa_trash_days_select';
        for (let day = 1; day <= 30; day++) {
            days.append(new Option(`보관 기간: ${day}일`, String(day), false, day === settings.trashDays));
        }
        days.addEventListener('change', () => {
            settings.trashDays = Number(days.value);
            saveSettings();
        });
        const most = document.createElement('select');
        most.className = 'text_pole stqa_trash_days_select';
        for (const count of [0, 10, 20, 30, 50, 100, 200]) {
            most.append(new Option(count ? `최대 ${count}개` : '최대 개수: 제한 없음', String(count), false, count === (Number(settings.trashMax) || 0)));
        }
        most.addEventListener('change', async () => {
            const before = Number(settings.trashMax) || 0;
            const next = Number(most.value);
            // A lower most cuts trash already kept: asked first
            if (next && (!before || next < before)
                && !await SillyTavern.getContext().Popup.show.confirm('휴지통', paintPalette(Object.assign(document.createElement('div'), { textContent: `채팅마다 ${next}개를 넘는 것은 오래된 것부터 지금 지워집니다.` })).outerHTML)) {
                most.value = String(before);
                return;
            }
            settings.trashMax = next;
            saveSettings();
            purgeTrash();
        });
        extra.append(days, most);
    } else if (key === 'extensionLinks') {
        extra.append(panelButton('fa-list-check', '항목 고르기', async () => {
            // Icons picked there show on the shortcuts too
            if (await pickExtensionLinks()) {
                applyFloatingSettings();
            }
        }));
    } else if (key === 'layoutManager') {
        extra.append(panelButton('fa-list-check', '메뉴 정리 열기', openLayoutEditor));
    }
    return extra;
}

function buildPanel() {
    const settings = getSettings();
    const panel = document.createElement('div');
    panel.className = 'stqa_panel stqa_set stqa_palette';
    panel.innerHTML = `
        <div class="stqa_set_head">
            <div class="stqa_set_title"><span class="stqa_set_brand"><i class="fa-solid fa-toolbox"></i></span><h3>편의성 모음</h3></div>
            <div class="stqa_set_head_end">
                <div class="stqa_set_palette_btn" role="button" tabindex="0" title="설정창 색"><i class="fa-solid fa-palette"></i></div>
                <label class="stqa_set_switch stqa_set_master"><span>사용</span><input type="checkbox" data-setting="enabled"></label>
            </div>
            <div class="stqa_set_palettes" hidden></div>
        </div>
        <div class="stqa_panel_search"><i class="fa-solid fa-magnifying-glass"></i><input class="text_pole" type="search" placeholder="기능 찾기 (휴지통, QR, 번역…)"></div>
        <div class="stqa_set_body">
            <div class="stqa_set_nav"></div>
            <span class="stqa_set_nav_more stqa_set_nav_left" hidden><i class="fa-solid fa-chevron-left"></i></span>
            <span class="stqa_set_nav_more stqa_set_nav_right" hidden><i class="fa-solid fa-chevron-right"></i></span>
            <div class="stqa_set_content">
                <div class="stqa_set_content_head"><b class="stqa_set_heading"></b><span class="stqa_set_count"></span></div>
                <div class="stqa_set_list"></div>
            </div>
        </div>`;
    panel.querySelector('[data-setting="enabled"]').checked = settings.enabled !== false;

    // Colours: 🎨 opens the choice (the theme's own among them)
    const palette = () => (PALETTES.some(({ id }) => id === settings.settingsPalette) ? settings.settingsPalette : PALETTES[0].id);
    panel.dataset.palette = palette();
    const palettes = panel.querySelector('.stqa_set_palettes');
    for (const { id, name, dots } of PALETTES) {
        const choice = document.createElement('div');
        choice.className = 'stqa_set_palette';
        choice.setAttribute('role', 'button');
        choice.tabIndex = 0;
        choice.dataset.id = id;
        choice.innerHTML = '<span class="stqa_set_palette_dot"></span><small></small>';
        // The main colour (밤: its dark ground), ringed inside with the other where shadows are drawn
        Object.assign(choice.querySelector('.stqa_set_palette_dot').style, { background: dots[0], boxShadow: `inset 0 0 0 4px ${dots[1]}, 0 0 0 1px rgba(0, 0, 0, 0.14)` });
        choice.querySelector('small').textContent = name;
        palettes.append(choice);
    }
    const markPalette = () => palettes.querySelectorAll('.stqa_set_palette').forEach(choice => choice.classList.toggle('stqa_set_current', choice.dataset.id === palette()));
    markPalette();
    panel.querySelector('.stqa_set_palette_btn').addEventListener('click', () => (palettes.hidden = !palettes.hidden));
    palettes.addEventListener('click', (event) => {
        const choice = event.target.closest('.stqa_set_palette');
        if (!choice) {
            return;
        }
        settings.settingsPalette = choice.dataset.id;
        panel.dataset.palette = choice.dataset.id;
        markPalette();
        saveSettings();
        palettes.hidden = true;
    });
    // A tap elsewhere closes the choice
    panel.addEventListener('click', (event) => {
        if (!palettes.hidden && !event.target.closest('.stqa_set_palettes, .stqa_set_palette_btn')) {
            palettes.hidden = true;
        }
    });

    const nav = panel.querySelector('.stqa_set_nav');
    const list = panel.querySelector('.stqa_set_list');
    const heading = panel.querySelector('.stqa_set_heading');
    const count = panel.querySelector('.stqa_set_count');
    const search = panel.querySelector('.stqa_panel_search input');

    // Every row once, in category order under its group's name; a category shows its own
    const rows = [];
    const groups = [];
    for (const { title, groups: categoryGroups } of CATEGORIES) {
        for (const [groupTitle, items] of categoryGroups) {
            if (groupTitle) {
                const label = document.createElement('div');
                label.className = 'stqa_set_group';
                label.dataset.category = title;
                label.textContent = groupTitle;
                list.append(label);
                groups.push(label);
            }
            for (const item of items) {
                const row = featureRow(item, title, groupTitle);
                list.append(row);
                rows.push(row);
            }
        }
    }
    const empty = document.createElement('div');
    empty.className = 'stqa_set_empty';
    list.append(empty);

    // ☆ on a row puts it in 즐겨찾기 (★), and takes it out again
    const favorites = () => (Array.isArray(settings.settingsFavorites) ? settings.settingsFavorites : []);
    const syncStar = (row) => {
        const on = favorites().includes(row.dataset.id);
        const star = row.querySelector('.stqa_set_fav');
        star.classList.toggle('stqa_set_fav_on', on);
        star.querySelector('i').className = `${on ? 'fa-solid' : 'fa-regular'} fa-star`;
    };
    rows.forEach(syncStar);
    list.addEventListener('click', (event) => {
        const star = event.target.closest('.stqa_set_fav');
        if (!star) {
            return;
        }
        const row = star.closest('.stqa_set_row');
        const id = row.dataset.id;
        const rest = favorites().filter(item => item !== id);
        settings.settingsFavorites = rest.length === favorites().length ? [...rest, id] : rest;
        saveSettings();
        syncStar(row);
        // (Taken out while looking at 즐겨찾기: it stays until the page is shown again)
    });

    const NAV = [{ title: FAVORITES_TITLE, icon: 'fa-star' }, ...CATEGORIES];
    const navButtons = NAV.map(({ title, icon }) => {
        const button = document.createElement('div');
        button.className = 'stqa_set_navbtn';
        button.setAttribute('role', 'button');
        button.tabIndex = 0;
        button.dataset.category = title;
        button.innerHTML = `<i class="fa-solid ${icon}"></i><span></span><small></small>`;
        button.querySelector('span').textContent = title;
        button.addEventListener('click', () => {
            search.value = '';
            show(title);
        });
        nav.append(button);
        return button;
    });

    // On a phone the categories scroll sideways: the ends fade (with an arrow) while there are
    // more that way
    const moreLeft = panel.querySelector('.stqa_set_nav_left');
    const moreRight = panel.querySelector('.stqa_set_nav_right');
    const syncNavEnds = () => {
        const sideways = nav.scrollWidth > nav.clientWidth + 4 && getComputedStyle(nav).flexDirection !== 'column';
        const left = sideways && nav.scrollLeft > 4;
        const right = sideways && nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4;
        nav.classList.toggle('stqa_nav_fade_l', left);
        nav.classList.toggle('stqa_nav_fade_r', right);
        moreLeft.hidden = !left;
        moreRight.hidden = !right;
        moreLeft.style.height = moreRight.style.height = `${nav.offsetHeight}px`;
    };
    nav.addEventListener('scroll', syncNavEnds, { passive: true });
    new ResizeObserver(syncNavEnds).observe(nav);

    // Features, not rows (a row may hold several)
    const onCount = (title) => {
        const keys = new Set(rows.filter(row => row.dataset.category === title)
            // (A row's own features: the switches of a feature's parts are not features)
            .flatMap(row => row.stqaKeys));
        return `${[...keys].filter(key => settings[key] !== false).length}/${keys.size}`;
    };
    const updateCounts = () => {
        navButtons.forEach(button => (button.querySelector('small').textContent = button.dataset.category === FAVORITES_TITLE ? '' : onCount(button.dataset.category)));
        if (!search.value.trim() && current !== FAVORITES_TITLE) {
            count.textContent = `켜짐 ${onCount(current)}`;
        }
    };

    let current = FAVORITES_TITLE;
    const show = (title) => {
        current = title;
        clearFound();
        const starred = title === FAVORITES_TITLE;
        const picked = favorites();
        rows.forEach((row) => {
            const at = picked.indexOf(row.dataset.id);
            row.hidden = starred ? at === -1 : row.dataset.category !== title;
            row.style.order = starred && at !== -1 ? String(at) : '';
        });
        groups.forEach(group => (group.hidden = starred || group.dataset.category !== title));
        empty.textContent = '☆ 를 누른 기능이 여기 모입니다.';
        empty.hidden = !starred || rows.some(row => !row.hidden);
        heading.textContent = title;
        count.textContent = '';
        navButtons.forEach(button => button.classList.toggle('stqa_set_current', button.dataset.category === title));
        updateCounts();
        list.scrollTop = 0;
        navButtons.find(button => button.dataset.category === title)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    };

    // Searching: every category's matching rows, with the words marked. A match only in a
    // row's help opens it (closed again when the search is)
    const marks = typeof Highlight === 'function' && globalThis.CSS?.highlights ? CSS.highlights : null;
    const clearFound = () => {
        marks?.delete('stqa-found');
        rows.forEach((row) => {
            row.querySelectorAll('.stqa_set_chip').forEach(chip => chip.classList.remove('stqa_chip_found', 'stqa_chip_dim'));
            row.querySelectorAll('.stqa_set_part').forEach(part => {
                part.hidden = false;
                if (part.dataset.autoOpen) {
                    part.open = false;
                    delete part.dataset.autoOpen;
                }
            });
            row.querySelector('.stqa_set_cat').hidden = true;
            if (row.dataset.autoHelp) {
                row.querySelector('.stqa_set_help').hidden = true;
                row.querySelector('.stqa_set_helpbtn').setAttribute('aria-expanded', 'false');
                delete row.dataset.autoHelp;
            }
        });
    };
    const markWords = (words) => {
        if (!marks) {
            return;
        }
        const ranges = [];
        for (const row of rows.filter(row => !row.hidden)) {
            const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                const text = node.data.toLowerCase();
                // (A letter whose lower case is longer would put the marks off: such text isn't marked)
                if (text.length !== node.data.length) {
                    continue;
                }
                for (const word of words) {
                    for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + word.length)) {
                        const range = new Range();
                        range.setStart(node, at);
                        range.setEnd(node, at + word.length);
                        ranges.push(range);
                    }
                }
            }
        }
        marks.set('stqa-found', new Highlight(...ranges));
    };
    const find = () => {
        const raw = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (!raw.length) {
            show(current);
            return;
        }
        clearFound();
        const words = raw.map(searchable);
        let found = 0;
        rows.forEach((row) => {
            row.hidden = !words.every(word => row.dataset.search.includes(word));
            row.style.order = '';
            if (row.hidden) {
                return;
            }
            found++;
            const cat = row.querySelector('.stqa_set_cat');
            cat.textContent = row.dataset.category;
            cat.hidden = false;
            const help = row.querySelector('.stqa_set_help');
            // A row of several, found by some of its chips (not by its own name): those chips
            // stand out and only their help opens
            const parts = row.stqaPartSearch;
            const hits = parts && !words.every(word => row.stqaOwnSearch.includes(word))
                ? Object.keys(parts).filter(key => words.every(word => parts[key].includes(word))) : [];
            if (hits.length) {
                row.querySelectorAll('.stqa_set_chip').forEach((chip) => {
                    const hit = hits.includes(chip.dataset.key);
                    chip.classList.toggle('stqa_chip_found', hit);
                    chip.classList.toggle('stqa_chip_dim', !hit);
                });
                row.querySelectorAll('.stqa_set_part').forEach(part => {
                    part.hidden = !hits.includes(part.dataset.key);
                    if (!part.hidden && !part.open) {
                        part.open = true;
                        part.dataset.autoOpen = '1';
                    }
                });
                if (help.hidden) {
                    help.hidden = false;
                    row.querySelector('.stqa_set_helpbtn').setAttribute('aria-expanded', 'true');
                    row.dataset.autoHelp = '1';
                }
                return;
            }
            const outside = searchable([...row.querySelectorAll('.stqa_set_name, .stqa_set_sum, .stqa_set_chip span')].map(node => node.textContent).join(' '));
            if (help.hidden && !words.every(word => outside.includes(word))) {
                help.hidden = false;
                row.querySelector('.stqa_set_helpbtn').setAttribute('aria-expanded', 'true');
                row.dataset.autoHelp = '1';
            }
        });
        groups.forEach(group => (group.hidden = true));
        empty.textContent = '찾은 기능이 없습니다.';
        empty.hidden = found > 0;
        heading.textContent = '검색 결과';
        count.textContent = `${found}개`;
        navButtons.forEach(button => button.classList.remove('stqa_set_current'));
        list.scrollTop = 0;
        markWords(raw);
    };
    search.addEventListener('input', find);
    // Opens on 즐겨찾기 when something starred is still there, else on the first category
    show(favorites().some(id => rows.some(row => row.dataset.id === id)) ? FAVORITES_TITLE : CATEGORIES[0].title);

    // Enter and Space press what is shown as a button (도움말 handles its own)
    panel.addEventListener('keydown', (event) => {
        const button = event.target.closest?.('[role="button"]');
        if (!button || button.classList.contains('stqa_set_helpbtn') || (event.key !== 'Enter' && event.key !== ' ')) {
            return;
        }
        event.preventDefault();
        button.click();
    });

    const syncMaster = () => panel.classList.toggle('stqa_set_all_off', settings.enabled === false);
    syncMaster();

    panel.addEventListener('change', (event) => {
        const target = event.target;
        if (target.dataset?.floatingButton) {
            // (One button of the shortcuts: only they follow, not every feature)
            settings.floatingButtons = { ...settings.floatingButtons, [target.dataset.floatingButton]: target.checked };
            saveSettings();
            applyFloatingSettings();
            applyPromptSwitch();
            return;
        } else if (target.dataset?.retryKind) {
            // (Not features of their own: not counted among them; read when a reply fails)
            settings[target.dataset.retryKind] = target.checked;
            saveSettings();
            return;
        } else if (target.dataset?.setting) {
            settings[target.dataset.setting] = target.checked;
            const row = target.closest('.stqa_set_row');
            row && syncRow(row);
            updateCounts();
        } else {
            return;
        }
        saveSettings();
        syncMaster();
        applyAll();
    });
    return panel;
}

let panelOpen = false;

async function openPanel() {
    // (Pressed twice: one window)
    if (panelOpen) {
        return;
    }
    panelOpen = true;
    const { Popup, POPUP_TYPE } = SillyTavern.getContext();
    try {
        // Search and categories stay put; only the list of features scrolls
        await new Popup(buildPanel(), POPUP_TYPE.TEXT, '', { okButton: '닫기', leftAlign: true, wide: true }).show();
    } finally {
        panelOpen = false;
        // (The search's marks)
        globalThis.CSS?.highlights?.delete('stqa-found');
    }
}

function addMenuButton() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu) {
        return;
    }
    const item = document.createElement('div');
    item.id = `${MODULE}_menu`;
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.tabIndex = 0;
    item.innerHTML = '<div class="fa-solid fa-toolbox extensionsMenuExtensionButton"></div><span>편의성 모음</span>';
    item.addEventListener('click', openPanel);
    item.addEventListener('keydown', event => (event.key === 'Enter' || event.key === ' ') && (event.preventDefault(), openPanel()));
    menu.append(item);
}

/** Starts one feature; one failing (an ST update changed what it needs) leaves the others running. */
function start(name, init) {
    try {
        const result = init();
        result?.catch?.(error => console.error(`[${MODULE}] ${name} failed`, error));
    } catch (error) {
        console.error(`[${MODULE}] ${name} failed`, error);
    }
}

(function init() {
    // First, before anything else can save a chat
    start('initSaveGuard', initSaveGuard);
    start('initErrorLog', initErrorLog);
    start('initVertexProfileFix', initVertexProfileFix);
    start('initPromptRenderFix', initPromptRenderFix);
    start('initDeleteButton', initDeleteButton);
    start('initChatPicker', initChatPicker);
    start('initNameOverride', initNameOverride);
    start('initSelectionTools', initSelectionTools);
    start('initMessageTools', initMessageTools);
    start('initQrBar', initQrBar);
    start('addMenuButton', addMenuButton);
    start('initLayoutManager', initLayoutManager);
    start('initFloatingPanel', initFloatingPanel);
    start('initQrInput', initQrInput);
    start('initStatusGuard', initStatusGuard);
    start('initDisplayTweaks', initDisplayTweaks);
    start('initFolders', initFolders);
    start('initPresetFolders', initPresetFolders);
    start('initPresetReplace', initPresetReplace);
    start('initToggleSets', initToggleSets);
    start('initRangeDelete', initRangeDelete);
    start('initCharListTools', initCharListTools);
    start('initChatExport', initChatExport);
    start('initChatName', initChatName);
    start('initChatNewName', initChatNewName);
    start('initChatReplace', initChatReplace);
    start('initChatSearch', initChatSearch);
    start('initChatSort', initChatSort);
    start('initChatManage', initChatManage);
    start('initMessageTrash', initMessageTrash);
    start('initReplyAlerts', initReplyAlerts);
    start('initEmptyReply', initEmptyReply);
    start('initPromptCopy', initPromptCopy);
    start('initSwipeList', initSwipeList);
    start('initBackupView', initBackupView);
    start('initExtensionLinks', initExtensionLinks);
    start('initWorldPicker', initWorldPicker);
    start('initPersonaTools', initPersonaTools);
    start('initKoFill', initKoFill);
    start('initEntryTranslate', initEntryTranslate);
    start('characterHome', applyCharacterHome);
    start('chatPhoto', applyChatPhoto);
    start('initCharacterPictures', initCharacterPictures);
    start('writingSlots', applyWritingSlots);
    start('promptSwitch', applyPromptSwitch);
    start('runnerReplace', applyRunnerReplace);
})();
