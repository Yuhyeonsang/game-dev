// 해역 노드 맵 · 특산품 · 동료 · 함선 · 밸런스 데이터 (MVP). DOM 의존 없음.
// ─────────────────────────────────────────────────────────────────────────────
// ⚠ TEMP 표시가 붙은 값은 모두 "사용자 확인 전 임시값"이다 (SPEC.md 10장 미결 사항).
//    항구·특산품·시세·거리·보상 수치를 바꿀 때는 이 파일만 고치면 된다.
// ─────────────────────────────────────────────────────────────────────────────
var G = globalThis.G = globalThis.G || {};

G.DATA = {
  // ── 특산품 3종 (TEMP) ─────────────────────────────────────────────
  // base = 기준 시세(금화 / 1단위). 항구별 실제 시세 = base × ports[].price[품목]
  // 2026-12-10 넓은 지도: 14종 (Codex 초안 → Claude 검토). w = 적재 칸 무게 (적재량 ÷ w 개까지 실음)
  goods: [
    { id: 'silk', name: '비단', icon: '🧵', base: 20, w: 1, grade: 'fine' },
    { id: 'porcelain', name: '도자기', icon: '🏺', base: 16, w: 1, grade: 'fine' },
    { id: 'pepper', name: '후추', icon: '🌶️', base: 12, w: 1, grade: 'common' },
    { id: 'metal', name: '금속 공예품', icon: '⚒️', base: 20, w: 1, grade: 'fine' },
    { id: 'paper', name: '종이', icon: '📜', base: 9, w: 1, grade: 'common' },
    { id: 'dye', name: '염료', icon: '🎨', base: 14, w: 1, grade: 'common' },
    { id: 'cotton', name: '면직물', icon: '☁️', base: 7, w: 2, grade: 'common' },
    { id: 'silver', name: '은', icon: '🪙', base: 50, w: 1, grade: 'rare' },
    { id: 'incense', name: '향목', icon: '🪔', base: 22, w: 2, grade: 'fine' },
    { id: 'rice', name: '쌀', icon: '🍚', base: 4, w: 2, grade: 'common' },
    { id: 'resin', name: '수지', icon: '💧', base: 9, w: 1, grade: 'common' },
    { id: 'clove', name: '정향', icon: '🪻', base: 44, w: 1, grade: 'rare' },
    { id: 'cinnamon', name: '계피', icon: '🟤', base: 18, w: 1, grade: 'fine' },
    { id: 'fish', name: '건어물', icon: '🐟', base: 6, w: 1, grade: 'common' },
    { id: 'tea', name: '차', icon: '🍵', base: 10, w: 1, grade: 'common', expansion: true },
    { id: 'silk_robe', name: '명 비단 장포', icon: '🐉', base: 30, w: 1, grade: 'fine', expansion: true },
    { id: 'lacquer', name: '칠기', icon: '🥣', base: 26, w: 1, grade: 'fine', expansion: true },
    { id: 'kosode', name: '고소데', icon: '👘', base: 30, w: 1, grade: 'fine', expansion: true },
    { id: 'katana', name: '일본도', icon: '⚔️', base: 35, w: 1, grade: 'fine', expansion: true },
    { id: 'ramie', name: '모시', icon: '🪴', base: 12, w: 1, grade: 'common', expansion: true },
    { id: 'ginseng', name: '인삼', icon: '🥕', base: 42, w: 1, grade: 'rare', expansion: true },
    { id: 'sulfur', name: '유황', icon: '🟨', base: 10, w: 1, grade: 'common', expansion: true },
    { id: 'ryukyu_lacquer', name: '류큐 칠기', icon: '🖌️', base: 28, w: 1, grade: 'fine', expansion: true },
    { id: 'sappanwood', name: '소목', icon: '🌳', base: 12, w: 2, grade: 'common', expansion: true },
    { id: 'embroidered_cover', name: '인도산 자수 덮개', icon: '🪡', base: 29, w: 1, grade: 'fine', expansion: true },
    { id: 'beeswax', name: '필리핀 밀랍', icon: '🐝', base: 10, w: 1, grade: 'common', expansion: true },
    { id: 'deerskin', name: '사슴가죽', icon: '🦌', base: 18, w: 2, grade: 'fine', expansion: true },
    { id: 'camphor', name: '보르네오 장뇌', icon: '🌲', base: 36, w: 1, grade: 'rare', expansion: true },
    { id: 'painted_cotton', name: '인도 채색 면포', icon: '🖼️', base: 20, w: 1, grade: 'fine', expansion: true },
    { id: 'nutmeg', name: '반다 육두구', icon: '🌰', base: 38, w: 1, grade: 'rare', expansion: true },
    { id: 'benzoin', name: '수마트라 안식향', icon: '🫧', base: 22, w: 1, grade: 'fine', expansion: true },
    { id: 'sapphire', name: '사파이어', icon: '💎', base: 68, w: 1, grade: 'rare', expansion: true },
    { id: 'ming_jacket', name: '명주 적삼', icon: '🦋', base: 25, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'joseon_robe', name: '모시 도포', icon: '🥋', base: 31, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'indigo_kimono', name: '쪽빛 기모노', icon: '🌊', base: 34, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'batik', name: '자바 바틱 사롱', icon: '🔳', base: 28, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'siam_sash', name: '시암 허리띠', icon: '🎗️', base: 17, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'brocade', name: '금실 비단', icon: '🏵️', base: 51, w: 1, grade: 'fine', shop: 'cloth', expansion: true },
    { id: 'abaca', name: '아바카 섬유', icon: '🌾', base: 11, w: 2, grade: 'common', shop: 'cloth', expansion: true },
    { id: 'chintz', name: '꽃무늬 면포', icon: '💮', base: 24, w: 1, grade: 'fine', shop: 'cloth', expansion: true },
    { id: 'indigo_cloth', name: '쪽빛 면포', icon: '🟦', base: 19, w: 1, grade: 'fine', shop: 'cloth', expansion: true },
    { id: 'hoi_silk', name: '호이안 생사', icon: '🐛', base: 23, w: 1, grade: 'fine', shop: 'cloth', expansion: true },
    { id: 'mace', name: '육두구 꽃껍질', icon: '🔴', base: 35, w: 1, grade: 'rare', shop: 'spice', expansion: true },
    { id: 'cardamom', name: '카다멈', icon: '🟢', base: 29, w: 1, grade: 'fine', shop: 'spice', expansion: true },
    { id: 'long_pepper', name: '긴후추', icon: '🌱', base: 21, w: 1, grade: 'fine', shop: 'spice', expansion: true },
    { id: 'star_anise', name: '팔각', icon: '⭐', base: 17, w: 1, grade: 'common', shop: 'spice', expansion: true },
    { id: 'ginger', name: '생강', icon: '🫚', base: 11, w: 1, grade: 'common', shop: 'spice', expansion: true },
    { id: 'celadon', name: '청자', icon: '🍐', base: 36, w: 2, grade: 'fine', shop: 'craft', expansion: true },
    { id: 'blue_white', name: '청화백자', icon: '⚪', base: 39, w: 2, grade: 'fine', shop: 'craft', expansion: true },
    { id: 'raku_bowl', name: '라쿠 찻사발', icon: '⚫', base: 26, w: 1, grade: 'fine', shop: 'craft', expansion: true },
    { id: 'mother_pearl_box', name: '나전함', icon: '🗃️', base: 43, w: 1, grade: 'fine', shop: 'craft', expansion: true },
    { id: 'woven_basket', name: '등나무 바구니', icon: '🧺', base: 14, w: 2, grade: 'common', shop: 'craft', expansion: true },
    { id: 'matcha', name: '말차', icon: '🍃', base: 22, w: 1, grade: 'fine', shop: 'food', expansion: true },
    { id: 'oolong', name: '우롱차', icon: '🫖', base: 18, w: 1, grade: 'fine', shop: 'food', expansion: true },
    { id: 'soy_paste', name: '된장', icon: '🍲', base: 10, w: 2, grade: 'common', shop: 'food', expansion: true },
    { id: 'coconut_sugar', name: '야자당', icon: '🥥', base: 13, w: 2, grade: 'common', shop: 'food', expansion: true },
    { id: 'jasmine_rice', name: '향미', icon: '🍙', base: 12, w: 2, grade: 'common', shop: 'food', expansion: true },
    { id: 'salt', name: '천일염', icon: '🧂', base: 8, w: 2, grade: 'common', shop: 'food', expansion: true },
    { id: 'licorice', name: '감초', icon: '🪄', base: 15, w: 1, grade: 'common', shop: 'medicine', expansion: true },
    { id: 'angelica', name: '당귀', icon: '🌷', base: 19, w: 1, grade: 'common', shop: 'medicine', expansion: true },
    { id: 'agarwood', name: '침향', icon: '🔥', base: 46, w: 1, grade: 'rare', shop: 'medicine', expansion: true },
    { id: 'aloe', name: '노회', icon: '🌵', base: 17, w: 1, grade: 'common', shop: 'medicine', expansion: true },
    { id: 'copper', name: '구리괴', icon: '🟠', base: 23, w: 2, grade: 'common', shop: 'metal', expansion: true },
    { id: 'iron_tools', name: '쇠 연장', icon: '🛠️', base: 16, w: 2, grade: 'common', shop: 'metal', expansion: true },
    { id: 'brass_bowl', name: '놋대접', icon: '🥘', base: 18, w: 2, grade: 'common', shop: 'metal', expansion: true },
    { id: 'tin', name: '주석괴', icon: '🧱', base: 21, w: 2, grade: 'common', shop: 'metal', expansion: true },
    { id: 'pearls', name: '진주', icon: '🦪', base: 61, w: 1, grade: 'rare', shop: 'luxury', expansion: true },
    { id: 'jade', name: '옥 장식', icon: '🍏', base: 57, w: 1, grade: 'rare', shop: 'luxury', expansion: true },
    { id: 'garnet', name: '석류석', icon: '♦️', base: 49, w: 1, grade: 'rare', shop: 'luxury', expansion: true },
    { id: 'coral_beads', name: '산호 구슬', icon: '🪸', base: 40, w: 1, grade: 'fine', shop: 'luxury', expansion: true },
    { id: 'rope', name: '삼 밧줄', icon: '🪝', base: 12, w: 2, grade: 'common', shop: 'wares', expansion: true },
    { id: 'cork', name: '코르크 마개', icon: '🍾', base: 10, w: 1, grade: 'common', shop: 'wares', expansion: true },
    { id: 'rattan', name: '등나무 줄기', icon: '🎋', base: 9, w: 2, grade: 'common', shop: 'wares', expansion: true },
    { id: 'hanbok_vest', name: '조선 배자', icon: '🪢', base: 24, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'ryukyu_robe', name: '류큐 쪽빛 겉옷', icon: '🌌', base: 26, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'sarong', name: '말레이 면 사롱', icon: '🔲', base: 19, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'ao_giao_linh', name: '교령 깃옷 (아오자이 원형)', icon: '🪶', base: 23, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'goa_shawl', name: '인도 서해안 면 숄', icon: '🔆', base: 18, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'hemp_cloth', name: '삼베', icon: '🕸️', base: 13, w: 2, grade: 'common', shop: 'cloth', expansion: true },
    { id: 'pineapple_fiber', name: '피냐 섬유', icon: '🍍', base: 16, w: 1, grade: 'common', shop: 'cloth', expansion: true },
    { id: 'turmeric', name: '강황', icon: '🟡', base: 12, w: 1, grade: 'common', shop: 'spice', expansion: true },
    { id: 'galangal', name: '갈랑갈', icon: '🍂', base: 14, w: 1, grade: 'common', shop: 'spice', expansion: true },
    { id: 'satsuma_cup', name: '사쓰마 찻잔', icon: '🍶', base: 24, w: 1, grade: 'fine', shop: 'craft', expansion: true },
    { id: 'burnay_jar', name: '루손 옹기', icon: '🫙', base: 18, w: 2, grade: 'common', shop: 'craft', expansion: true },
    { id: 'carved_ivory', name: '상아 조각', icon: '🗿', base: 38, w: 1, grade: 'fine', shop: 'craft', expansion: true },
    { id: 'rice_cracker', name: '쌀과자', icon: '🍘', base: 9, w: 1, grade: 'common', shop: 'food', expansion: true },
    { id: 'dried_longan', name: '말린 용안', icon: '🍇', base: 14, w: 1, grade: 'common', shop: 'food', expansion: true },
    { id: 'tamarind', name: '타마린드', icon: '🥜', base: 13, w: 1, grade: 'common', shop: 'food', expansion: true },
    { id: 'mugwort', name: '약쑥', icon: '☘️', base: 12, w: 1, grade: 'common', shop: 'medicine', expansion: true },
    { id: 'dried_jujube', name: '말린 대추', icon: '🫘', base: 14, w: 1, grade: 'common', shop: 'medicine', expansion: true },
    { id: 'myrobalan', name: '가자 열매', icon: '🫒', base: 19, w: 1, grade: 'common', shop: 'medicine', expansion: true },
    { id: 'steel_ingot', name: '강철괴', icon: '🛡️', base: 30, w: 2, grade: 'fine', shop: 'metal', expansion: true },
    { id: 'iron_nails', name: '철못', icon: '📌', base: 12, w: 2, grade: 'common', shop: 'metal', expansion: true },
    { id: 'bronze_bell', name: '청동 종', icon: '🔔', base: 32, w: 2, grade: 'fine', shop: 'metal', expansion: true },
    { id: 'rock_crystal', name: '수정 장식', icon: '🔹', base: 35, w: 1, grade: 'fine', shop: 'luxury', expansion: true },
    { id: 'gold_filigree', name: '금세공 장식', icon: '👑', base: 62, w: 1, grade: 'fine', shop: 'luxury', expansion: true },
    { id: 'amber_beads', name: '호박 구슬', icon: '🍯', base: 44, w: 1, grade: 'fine', shop: 'luxury', expansion: true },
    { id: 'palm_mat', name: '야자잎 돗자리', icon: '🟫', base: 11, w: 2, grade: 'common', shop: 'wares', expansion: true },
    { id: 'bamboo_case', name: '대나무 통', icon: '📦', base: 9, w: 1, grade: 'common', shop: 'wares', expansion: true },
    { id: 'coir_brush', name: '야자섬유 솔', icon: '🧹', base: 9, w: 1, grade: 'common', shop: 'wares', expansion: true },
    { id: 'jeogori', name: '한복 저고리', icon: '🎀', base: 20, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'gat', name: '말총 갓', icon: '🎩', base: 35, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'manggeon', name: '말총 망건', icon: '➰', base: 16, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'hakama', name: '하카마', icon: '👖', base: 22, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'haori', name: '하오리', icon: '🧥', base: 37, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'geta', name: '나무 게타', icon: '🩴', base: 15, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'ming_bijia', name: '비갑 덧옷', icon: '🦺', base: 28, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'ming_shoes', name: '명 자수 신발', icon: '🥿', base: 32, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'bingata_robe', name: '빈가타 염색옷', icon: '🌺', base: 49, w: 1, grade: 'rare', shop: 'clothes', expansion: true },
    { id: 'basho_robe', name: '바쇼후 파초섬유 옷', icon: '🍌', base: 21, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'non_la', name: '논라 삿갓', icon: '🔺', base: 13, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'ao_vien_linh', name: '원령 비단 포', icon: '🟣', base: 36, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'pha_nung', name: '파 농 허리옷', icon: '🌅', base: 19, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'siam_sarong', name: '시암 실크 사롱', icon: '🦚', base: 40, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'songket_wrap', name: '송켓 금실 허리옷', icon: '✨', base: 47, w: 1, grade: 'rare', shop: 'clothes', expansion: true },
    { id: 'kebaya', name: '케바야 앞여밈 저고리', icon: '👚', base: 32, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'aceh_headcloth', name: '아체 수놓은 머릿수건', icon: '🧿', base: 23, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'malay_silk_sarong', name: '말레이 비단 사롱', icon: '🟩', base: 35, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'javanese_headcloth', name: '자바 바틱 머릿수건', icon: '🟧', base: 18, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'dhoti', name: '무명 도티', icon: '⬜', base: 17, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'sari', name: '말라바르 사리', icon: '🪷', base: 35, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'chintz_shawl', name: '친츠 숄', icon: '🌸', base: 43, w: 1, grade: 'rare', shop: 'clothes', expansion: true },
    { id: 'ceylon_sarong', name: '실론 면 사롱', icon: '🌐', base: 19, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'ceylon_jacket', name: '실론 짧은 상의', icon: '👕', base: 21, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'ceylon_wrap', name: '실론 어깨걸이', icon: '🧣', base: 25, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'velvet_doublet', name: '벨벳 더블릿', icon: '🔶', base: 59, w: 1, grade: 'rare', shop: 'clothes', expansion: true },
    { id: 'lace_collar', name: '레이스 칼라', icon: '❄️', base: 38, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'felt_hat', name: '챙 넓은 펠트 모자', icon: '👒', base: 25, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'leather_boots', name: '가죽 장화', icon: '👢', base: 33, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'ternate_wrap', name: '테르나테 줄무늬 허리옷', icon: '🟥', base: 22, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'ternate_headcloth', name: '테르나테 머릿수건', icon: '🔷', base: 15, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'ternate_tunic', name: '테르나테 면 긴옷', icon: '🟪', base: 26, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'songket_cloth', name: '송켓 금실 직물', icon: '🧶', base: 42, w: 1, grade: 'fine', shop: 'cloth', expansion: true },
    { id: 'ryukyu_silk_wrap', name: '류큐 줄무늬 비단 띠', icon: '🔵', base: 33, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'palm_vinegar', name: '야자 식초', icon: '🧴', base: 11, w: 2, grade: 'common', shop: 'food', expansion: true },
    { id: 'daiviet_sash', name: '대월 생사 허리띠', icon: '🔸', base: 16, w: 1, grade: 'common', shop: 'clothes', expansion: true },
    { id: 'siam_shoulder_cloth', name: '시암 어깨걸이 천', icon: '🌓', base: 27, w: 1, grade: 'fine', shop: 'clothes', expansion: true },
    { id: 'cumin', name: '쿠민 씨앗', icon: '🍛', base: 15, w: 1, grade: 'common', shop: 'spice', expansion: true },
    { id: 'rhubarb_root', name: '대황 뿌리', icon: '🥬', base: 20, w: 1, grade: 'fine', shop: 'medicine', expansion: true },
    { id: 'ebony', name: '흑단 목재', icon: '🪵', base: 28, w: 3, grade: 'fine', shop: 'wares', expansion: true },
    { id: 'raw_ivory', name: '상아 원재', icon: '🐘', base: 54, w: 2, grade: 'rare', shop: 'luxury', expansion: true },
    { id: 'tortoiseshell', name: '대모 거북 등껍질', icon: '🐢', base: 48, w: 1, grade: 'rare', shop: 'luxury', expansion: true },
    { id: 'inkstick', name: '송연 먹', icon: '⬛', base: 17, w: 1, grade: 'common', shop: 'wares', expansion: true },
    { id: 'folding_fan', name: '접이식 부채', icon: '🪭', base: 21, w: 1, grade: 'fine', shop: 'craft', expansion: true },
    { id: 'paper_umbrella', name: '기름종이 우산', icon: '☂️', base: 19, w: 2, grade: 'common', shop: 'wares', expansion: true },
    { id: 'bronze_mirror', name: '청동 거울', icon: '🪞', base: 29, w: 2, grade: 'fine', shop: 'craft', expansion: true },
    { id: 'spring_clock', name: '태엽 탁상시계', icon: '🕰️', base: 78, w: 2, grade: 'rare', shop: 'craft', expansion: true },
    { id: 'glass_beads', name: '유리 구슬', icon: '🔮', base: 24, w: 1, grade: 'fine', shop: 'craft', expansion: true },
    { id: 'iron_ingot', name: '철괴', icon: '🔩', base: 17, w: 3, grade: 'common', shop: 'metal', expansion: true },
    { id: 'kris', name: '크리스 단검', icon: '🗡️', base: 36, w: 1, grade: 'fine', shop: 'metal', expansion: true },
  ],

  // ── 넓은 지도 (2026-12-10) ── 실제 지도(경도·위도). x, y(0~1)는 아래 색인에서 geo로 계산
  // area = 구역: 1 처음부터, 2~4는 해적 해역 위험도를 BAL.areas[].need만큼 제압하면 열림
  // price = 기준 시세 배율. 0.7 이하 = "싼 곳(산지)", 1.4 이상 = "비싼 곳"
  geo: { lon0: 68, lon1: 146, lat0: 42, lat1: -10 },
  // 산지·중계 공급과 지정 구매처는 항구별로 적용한다.
  commerce: {
    ningbo: { origin: 'silk porcelain tea licorice dried_jujube inkstick paper_umbrella bronze_mirror rhubarb_root' },
    quanzhou: { origin: 'silk porcelain tea blue_white oolong paper_umbrella' },
    guangzhou: { origin: 'silk porcelain tea brocade star_anise jade dried_longan', rare: { silver: 1.65 }, restricted: ['katana'] },
    nagasaki: { origin: 'fish metal lacquer katana matcha copper satsuma_cup' },
    sakai: { origin: 'fish metal lacquer katana indigo_kimono raku_bowl iron_tools rice_cracker iron_nails iron_ingot folding_fan' },
    malacca: { origin: 'ginger tin rattan palm_mat songket_cloth', relay: 'pepper clove cotton', rare: { sapphire: 1.55 } },
    busan: { origin: 'paper fish ramie ginseng celadon soy_paste angelica hemp_cloth mugwort', restricted: ['katana'] },
    naha: { origin: 'sulfur ryukyu_lacquer mother_pearl_box salt', relay: 'sappanwood dye' },
    macau: { relay: 'porcelain coral_beads cork amber_beads spring_clock glass_beads', rare: { ginseng: 1.55 } },
    goa: { origin: 'cotton embroidered_cover indigo_cloth brass_bowl goa_shawl carved_ivory', relay: 'spring_clock glass_beads' },
    manila: { origin: 'beeswax abaca pearls rope pineapple_fiber burnay_jar tortoiseshell palm_vinegar', relay: 'silver glass_beads', rare: { camphor: 1.55, nutmeg: 1.55 } },
    hoian: { origin: 'incense silk pepper hoi_silk agarwood bronze_bell bamboo_case' },
    ayutthaya: { origin: 'rice sappanwood deerskin jasmine_rice galangal raw_ivory' },
    brunei: { origin: 'resin camphor woven_basket agarwood rope gold_filigree songket_cloth tortoiseshell' },
    banten: { origin: 'pepper coconut_sugar kris palm_vinegar', relay: 'painted_cotton' },
    ternate: { origin: 'clove mace tortoiseshell', relay: 'nutmeg' },
    aceh: { origin: 'pepper long_pepper rattan songket_cloth', relay: 'benzoin' },
    colombo: { origin: 'cinnamon sapphire aloe garnet rock_crystal coir_brush ebony', imports: 'cotton' },
    calicut: { origin: 'cotton pepper painted_cotton chintz cardamom turmeric tamarind myrobalan steel_ingot', relay: 'cumin' },
  },

  ports: [
    { id: 'nagasaki',  name: '나가사키', lon: 129.87, lat: 32.75, area: 1, price: { silk: 1.6, porcelain: 1.5, pepper: 1.2, metal: 1, paper: 1, dye: 1, cotton: 1, silver: 1, incense: 1, rice: 1, resin: 1, clove: 1, cinnamon: 1, fish: 0.6 }, nation: 'japan' }, // 산지 없음, 대부분 비싸게 삼
    { id: 'ningbo',    name: '닝보',     lon: 121.7,  lat: 29.9,  area: 1, price: { silk: 0.6, porcelain: 1, pepper: 1.4, metal: 1, paper: 1, dye: 1, cotton: 1, silver: 1, incense: 1, rice: 1, resin: 1, clove: 1, cinnamon: 1, fish: 1 }, nation: 'ming' }, // 비단 산지
    { id: 'quanzhou',  name: '취안저우', lon: 118.75, lat: 24.8,  area: 1, price: { silk: 1, porcelain: 0.6, pepper: 1.3, metal: 1, paper: 1, dye: 1, cotton: 1, silver: 1, incense: 1, rice: 1, resin: 1, clove: 1, cinnamon: 1, fish: 1 }, nation: 'ming' }, // 도자기 산지
    { id: 'malacca',   name: '말라카',   lon: 102.25, lat: 2.15,  area: 1, price: { silk: 1.5, porcelain: 1.6, pepper: 0.5, metal: 1, paper: 1, dye: 1, cotton: 1, silver: 1, incense: 1, rice: 1, resin: 1, clove: 1, cinnamon: 1, fish: 1 }, nation: 'malay' }, // 후추 산지
    { id: 'busan',     name: '부산포',   lon: 129.05, lat: 35.0,  area: 2, price: { silk: 1.3, porcelain: 1.6, pepper: 1.5, metal: 1, paper: 0.55, dye: 1, cotton: 1, silver: 1, incense: 1, rice: 1, resin: 1, clove: 1, cinnamon: 1, fish: 0.6 }, nation: 'joseon' },
    { id: 'sakai',     name: '사카이',   lon: 135.3,  lat: 34.55, area: 2, price: { silk: 1.7, porcelain: 1.5, pepper: 1.3, metal: 0.55, paper: 1, dye: 1, cotton: 1, silver: 1, incense: 1, rice: 1, resin: 1, clove: 1, cinnamon: 1, fish: 1 }, nation: 'japan' },
    { id: 'naha',      name: '나하',     lon: 127.62, lat: 26.2,  area: 2, price: { silk: 1.2, porcelain: 1.1, pepper: 1.1, metal: 1.6, paper: 1, dye: 0.55, cotton: 1, silver: 1, incense: 1, rice: 1.5, resin: 1, clove: 1, cinnamon: 1, fish: 1 }, nation: 'ryukyu' }, // 중계 무역항
    { id: 'guangzhou', name: '광저우',   lon: 113.4,  lat: 22.9,  area: 2, price: { silk: 0.55, porcelain: 0.6, pepper: 1.5, metal: 1, paper: 1, dye: 1.6, cotton: 1, silver: 1.65, incense: 1, rice: 1, resin: 1, clove: 1, cinnamon: 1, fish: 1 }, nation: 'ming' },
    { id: 'macau',     name: '마카오',   lon: 113.6,  lat: 22.1,  area: 2, price: { silk: 1.1, porcelain: 0.65, pepper: 1.7, metal: 1, paper: 1.8, dye: 1, cotton: 1, silver: 1, incense: 1.6, rice: 1, resin: 1, clove: 1, cinnamon: 1, fish: 1 }, nation: 'portugal' },
    { id: 'manila',    name: '마닐라',   lon: 120.85, lat: 14.55, area: 2, price: { silk: 1.8, porcelain: 1.5, pepper: 1, metal: 1, paper: 1, dye: 1, cotton: 1, silver: 0.6, incense: 1, rice: 1, resin: 1.8, clove: 1.65, cinnamon: 1, fish: 1 }, nation: 'spain' },
    { id: 'hoian',     name: '호이안',   lon: 108.4,  lat: 15.9,  area: 3, price: { silk: 0.9, porcelain: 1.3, pepper: 0.9, metal: 1.5, paper: 1, dye: 1, cotton: 1, silver: 1, incense: 0.55, rice: 1, resin: 1, clove: 1, cinnamon: 1, fish: 1.75 }, nation: 'daiviet' },
    { id: 'ayutthaya', name: '아유타야', lon: 100.6,  lat: 13.35, area: 3, price: { silk: 1.5, porcelain: 1.5, pepper: 0.9, metal: 1, paper: 1, dye: 1, cotton: 1, silver: 1, incense: 1, rice: 0.5, resin: 1, clove: 1, cinnamon: 1, fish: 1 }, nation: 'siam' },
    { id: 'brunei',    name: '브루나이', lon: 114.9,  lat: 5.0,   area: 3, price: { silk: 1.5, porcelain: 1.2, pepper: 0.9, metal: 1, paper: 1, dye: 1, cotton: 1, silver: 1, incense: 1, rice: 1.85, resin: 0.55, clove: 1, cinnamon: 1, fish: 1 }, nation: 'brunei' },
    { id: 'banten',    name: '반텐',     lon: 106.15, lat: -5.9,  area: 3, price: { silk: 1.5, porcelain: 1.5, pepper: 0.5, metal: 1, paper: 1, dye: 1, cotton: 1, silver: 1, incense: 1, rice: 1, resin: 1.8, clove: 1, cinnamon: 1, fish: 1 }, nation: 'banten' },
    { id: 'ternate',   name: '테르나테', lon: 127.3,  lat: 0.8,   area: 3, price: { silk: 1.6, porcelain: 1.6, pepper: 0.9, metal: 1, paper: 1, dye: 1, cotton: 1, silver: 1, incense: 1, rice: 1, resin: 1, clove: 0.6, cinnamon: 1, fish: 1 }, nation: 'ternate' },
    { id: 'aceh',      name: '아체',     lon: 95.4,   lat: 5.7,   area: 4, price: { silk: 1.5, porcelain: 1.5, pepper: 0.5, metal: 1, paper: 1, dye: 1, cotton: 1, silver: 1, incense: 1, rice: 1, resin: 1, clove: 1, cinnamon: 1.6, fish: 1 }, nation: 'aceh' },
    { id: 'colombo',   name: '콜롬보',   lon: 79.8,   lat: 6.95,  area: 4, price: { silk: 1.5, porcelain: 1.6, pepper: 0.9, metal: 1, paper: 1, dye: 1, cotton: 1.75, silver: 1, incense: 1, rice: 1, resin: 1, clove: 1, cinnamon: 0.55, fish: 1 }, nation: 'kotte' },
    { id: 'calicut',   name: '캘리컷',   lon: 75.7,   lat: 11.25, area: 4, price: { silk: 1.6, porcelain: 1.7, pepper: 0.9, metal: 1, paper: 1, dye: 1, cotton: 0.55, silver: 1, incense: 1, rice: 1, resin: 1, clove: 1, cinnamon: 1, fish: 1 }, nation: 'calicut' },
    { id: 'goa',       name: '고아',     lon: 73.75,  lat: 15.5,  area: 4, price: { silk: 1.7, porcelain: 1.3, pepper: 1.8, metal: 1, paper: 1, dye: 1.85, cotton: 0.6, silver: 1, incense: 1, rice: 1, resin: 1, clove: 1, cinnamon: 1.7, fish: 1 }, nation: 'portugal' },
  ],

  // ── 항로 ── 항구 사이 연결선. days 없으면 거리로 계산. via = 땅을 돌아가는 경유점 [경도, 위도]
  lanes: [
    { a: 'ningbo',   b: 'nagasaki', days: 4, typhoon: true },
    { a: 'ningbo',   b: 'quanzhou', days: 3, via: [[121.2, 27.5], [120.2, 25.9]] },
    { a: 'quanzhou', b: 'nagasaki', days: 5, typhoon: true },
    { a: 'quanzhou', b: 'malacca',  days: 8, via: [[110.2, 12.5], [105.8, 5.0], [104.5, 1.3]] },
    { a: 'nagasaki', b: 'busan' },
    { a: 'ningbo',   b: 'busan' },
    { a: 'nagasaki', b: 'sakai', via: [[129.7, 31.3], [131.9, 30.9], [133.2, 32.3], [135.0, 33.6]] },
    { a: 'nagasaki', b: 'naha' },
    { a: 'ningbo',   b: 'naha' },
    { a: 'naha',     b: 'manila', typhoon: true, via: [[123.0, 19.2], [120.3, 19.0], [119.5, 16.5], [120.2, 14.6]] },
    { a: 'quanzhou', b: 'guangzhou', via: [[117.8, 23.5], [115.6, 22.4], [114.0, 22.0]] },
    { a: 'guangzhou', b: 'macau' },
    { a: 'macau',    b: 'manila', typhoon: true, via: [[120.2, 14.6]] },
    { a: 'quanzhou', b: 'manila', via: [[119.4, 16.5], [120.2, 14.6]] },
    { a: 'macau',    b: 'hoian', via: [[111.8, 18.0]] },
    { a: 'hoian',    b: 'ayutthaya', via: [[109.6, 12.2], [107.2, 9.6], [104.6, 8.0], [102.2, 10.6], [100.9, 12.6]] },
    { a: 'ayutthaya', b: 'malacca', via: [[101.0, 10.5], [102.8, 7.8], [104.5, 3.6], [104.5, 1.3]] },
    { a: 'macau',    b: 'brunei' },
    { a: 'malacca',  b: 'brunei', via: [[104.5, 1.3], [108.0, 3.0]] },
    { a: 'manila',   b: 'brunei', via: [[120.2, 14.6], [119.0, 12.5], [116.5, 9.0]] },
    { a: 'brunei',   b: 'ternate', via: [[116.2, 7.6], [119.6, 6.1], [123.0, 3.0]] },
    { a: 'malacca',  b: 'banten', via: [[104.5, 1.3], [105.2, 0.0], [106.6, -3.0]] },
    { a: 'brunei',   b: 'banten', via: [[110.2, 3.0], [108.2, 1.0], [108.2, -3.5]] },
    { a: 'ternate',  b: 'banten', via: [[127.2, -1.6], [123.6, -5.6], [115.0, -5.4], [109.0, -5.4]] },
    { a: 'malacca',  b: 'aceh', monsoon: true, via: [[101.0, 2.8], [99.6, 4.4], [97.6, 6.1]] },
    { a: 'aceh',     b: 'colombo', monsoon: true },
    { a: 'colombo',  b: 'calicut', monsoon: true, via: [[77.6, 7.3], [76.0, 9.0]] },
    { a: 'calicut',  b: 'goa', monsoon: true, via: [[74.6, 12.0], [73.5, 14.5]] },
  ],

  // ── 위험 해역 1곳 (TEMP) ─────────────────────────────────────────
  // links = 지도에 빨간 점선으로 이어 보여 줄 항구 (자동 항로에는 포함되지 않음)
  zones: [
    {
      id: 'pirate_sea', name: '남중국해 해적 해역', lon: 112.8, lat: 13.2, links: ['quanzhou', 'malacca'],
      firstClearCrew: 'heuksu', // 첫 클리어 보상: 특수 동료
      // 원정 전투 공간 (논리 좌표, BAL.exp.arenaW × arenaH 기준)
      arena: {
        wind: { ang: -1.25 }, // 시작 바람: 바람이 불어 가는 방향(라디안, -π/2 = 화면 위쪽). 이후 주기적으로 바뀜
        reefs: [ // 암초: 적·내 포탄을 막는 엄폐물, 부딪히면 내구도 감소 + 튕겨 나며 감속
          { x: 80,  y: 170, r: 24 },
          { x: 285, y: 120, r: 18 },
          { x: 250, y: 300, r: 28 },
          { x: 100, y: 360, r: 20 },
        ],
        lands: [ // 연안(육지): 암초와 같은 충돌·엄폐 규칙, 크기만 큼
          { x: -45, y: 455, r: 95 },
          { x: 400, y: 40,  r: 75 },
        ],
        currents: [ // 해류: 구역 안에서 배를 (vx, vy) 방향으로 밀어 줌
          { x: 0, y: 222, w: 360, h: 44, vx: 30, vy: 0 },
        ],
        swells: [ // 너울(파도) 구역: 배를 출렁이며 밀고, 안에서 쏘는 내 포탄이 더 흩어짐
          { x: 280, y: 420, r: 62 },
          { x: 150, y: 90,  r: 55 },
        ],
      },
    },
  ],

  // ── 나라 (간부 국적·강점) 2026-12-09 ── strong = 고용 때 그 능력치 +natBonus
  nations: [
    { id: 'ming',  name: '명',     icon: '🏯', strong: 'trade', names: ['왕린', '천우', '장하오', '류청', '저우밍'] },
    { id: 'japan', name: '일본',   icon: '⛩️', strong: 'gun',   names: ['겐지', '사부로', '다케루', '하루', '소스케'] },
    { id: 'malay', name: '말레이', icon: '🌴', strong: 'nav',   names: ['하산', '아마드', '라자', '이스칸', '무사'] },
    // 넓은 지도 나라들 (2026-12-10). 그 나라 항구와 우호를 쌓으면 주점에 그 나라 손님이 옴
    { id: 'joseon',   name: '조선',     icon: '🎎', strong: 'gun',   names: ['돌쇠', '만석', '복동', '칠성', '덕배'] },
    { id: 'ryukyu',   name: '류큐',     icon: '🐚', strong: 'nav',   names: ['나칸다', '긴조', '마부이', '오야케', '데이라'] },
    { id: 'portugal', name: '포르투갈', icon: '⛪', strong: 'nav',   names: ['주앙', '페드루', '디오구', '안토니우', '페르낭'] },
    { id: 'spain',    name: '스페인',   icon: '👑', strong: 'gun',   names: ['미겔', '후안', '로드리고', '카를로스', '디에고'] },
    { id: 'daiviet',  name: '대월',     icon: '🐉', strong: 'trade', names: ['응우옌', '쩐', '레반', '호앙', '팜'] },
    { id: 'siam',     name: '시암',     icon: '🐘', strong: 'trade', names: ['솜차이', '쁘라삿', '나린', '깨우', '분미'] },
    { id: 'brunei',   name: '브루나이', icon: '🕌', strong: 'trade', names: ['볼키아', '아왕', '다우드', '유수프', '하킴'] },
    { id: 'banten',   name: '반텐',     icon: '🌶️', strong: 'trade', names: ['하사누딘', '유숩', '아궁', '수탄', '와흐유'] },
    { id: 'ternate',  name: '테르나테', icon: '🌋', strong: 'nav',   names: ['바불라', '하이룬', '사이드', '무다', '카이칠'] },
    { id: 'aceh',     name: '아체',     icon: '⚔️', strong: 'gun',   names: ['이스칸다르', '알리', '테우쿠', '무하맛', '압둘'] },
    { id: 'kotte',    name: '실론',     icon: '🐅', strong: 'nav',   names: ['부와네카', '다르마', '위자야', '라자싱하', '세나'] },
    { id: 'calicut',  name: '캘리컷',   icon: '🪷', strong: 'trade', names: ['마나비크라마', '쿤잘리', '라만', '고빈단', '케랄란'] },
  ],

  // ── 옛 동료 (2026-12-09 폐지: 주점 선원으로 통합). 예전 저장의 동료를 같은 이름의 선원으로 바꿀 때만 씀 ──
  // conv = 바뀔 선원의 출신·강한 능력치
  crew: [
    { id: 'jinseo',  name: '진서',   role: 'merchant', nation: 'ming', strong: 'trade', cost: 400, trade: 0.10, desc: '꼼꼼한 장부 담당' },
    { id: 'bau',     name: '바우',   role: 'fighter', nation: 'malay', strong: 'gun', cost: 600, fire: 2, hp: 15, desc: '힘센 포수' },
    { id: 'aya',     name: '아야',   role: 'merchant', nation: 'japan', strong: 'trade', cost: 1800, trade: 0.15, desc: '항구마다 단골이 있는 상인' },
    { id: 'luis',    name: '루이스', role: 'fighter', nation: 'malay', strong: 'gun', cost: 2400, fire: 3, hp: 20, desc: '노련한 검객' },
    { id: 'heuksu',  name: '흑수',   role: 'fighter', nation: 'ming', strong: 'gun', cost: null, special: true, fire: 4, hp: 30, desc: '해적 해역 첫 돌파 보상 (특수 동료)' },
  ],

  // ── 함선 강화 항목 ──
  upgrades: [
    { id: 'hull',   name: '선체 보강', stat: '내구도' },
    { id: 'cannon', name: '대포 증설', stat: '화력' },
    { id: 'sail',   name: '돛 개량',   stat: '속도' },
    { id: 'hold',   name: '화물칸 확장', stat: '적재량' },
  ],

  roleName: { merchant: '상인', fighter: '전투원', navigator: '항해사' },
};

// ── 밸런스 수치 (전부 TEMP) ──────────────────────────────────────────
G.BAL = {
  // 계절 항로 (2026-12-10, 게임용 각색): monsoon 항로(인도양)는 여름·가을에 서쪽행 ×fast·동쪽행 ×slow, 겨울·봄엔 반대. typhoon 항로(동아시아)는 여름에 ×typhoon
  monsoon: { fast: 0.8, slow: 1.2, typhoon: 1.25 },
  // 구역 개방: 해적 해역(pirate_sea) 위험도 need를 제압하면 그 구역 항구가 열림 (2026-12-10 넓은 지도)
  areas: [
    { id: 1, name: '동중국해', need: 0 },
    { id: 2, name: '조선·일본·남중국해 북부', need: 3 },
    { id: 3, name: '남중국해·자바해', need: 5 },
    { id: 4, name: '인도양', need: 7 },
  ],
  start: { gold: 150, supplies: 6, seed: 20261206, route: ['ningbo', 'nagasaki'] },

  voyage: {
    daysPerSec: 0.15,       // 기본 항해 속도: 항해일 4일 ≈ 26.7초
    sailSpeedPerLv: 0.10,   // 돛 강화 1단계당 +10%
    dockSec: 2.5,           // 항구 정박(매매) 시간
    profitMul: 3.0,         // 2026-12-10 (8/3에 수요 회복 둔화분 보정) 항해를 느리게(×8/3) 한 만큼 항차 차익을 키워 분당 수익 유지 (사용자: 배가 너무 빠름)
    suppliesEvery: 2,       // 입항 4번마다 물자 +1 (확률 아님, 확정 주기). 물자는 원정이 주 공급원 (2026-12-08 밸런스)
    encounterChance: 0.25,  // 근해 해적 조우 확률(항해 1회당) → 자동 전투로 격퇴
    bountyBase: 10, bountyPerFire: 2, // 격퇴 현상금 = base + 화력 × perFire
  },

  // 수요 포화 (2026-12-08): 한 항구에 판 단위마다 그 품목 판매가 배율 −drop (최소 floor), 초당 남은 부족분의 recover 비율씩 회복
  market: { drop: 0.015, floor: 0.4, recover: 0.0094 }, // recover: 2026-12-10 항해가 8/3배 느려져 회복도 같은 비율로 (0.025 → 0.0094)

  pirate: { chance: [0, 0.10, 0.20, 0.30], delaySec: 6, feeSec: 5, alertSec: 15, clearDepartures: 3, zoneRadius: 0.06 },
  offline: { maxHours: 8, efficiency: 0.5, suppliesEff: 0.3, minSec: 60 }, // 오프라인 보상: 최대 8시간, 금화 50% · 물자 30%

  ship: {
    baseCapacity: 5, manualCapacity: 15, capacityPerLv: 2,   // 적재량(특산품 단위)
    baseHp: 120, hpPerLv: 25,            // 내구도 (원정)
    baseFire: 8, firePerLv: 5,           // 화력 (포탄 1발 피해, 근해 현상금)
    baseSpeed: 70, speedPerLv: 5,        // 원정 최고 속도(px/s). 2026-12-07 크게 하향 (묵직한 범선)
    // 현측 포 (SPEC 3.4): 현(좌·우)당 동시 발사 포탄 수 = baseGuns + 편성 전투원마다 (1 + floor((Lv-1)/2)), 최대 maxGuns
    baseGuns: 2, maxGuns: 8, gunsPerCannonLv: 5, // 2026-12-09: 대포 증설 5단계마다 현당 +1, 최대 8
    // 재장전(초) = baseReload / (1 + reloadPerLv × 편성 전투원 Lv 합), 최소 minReload
    baseReload: 2.8, reloadPerLv: 0.08, minReload: 1.2,
  },
  // 항구 우호도: 그 항구에 판 누적 수량이 at을 넘을 때마다 그 항구 판매가 +per. 2026-12-09 라운드 46
  friend: { at: [150, 600, 2000, 6000], per: 0.02 },
  // 항구 소문(시세 호황): every초마다 한 항구의 한 품목 판매가가 mul배로 dur초 동안. 2026-12-09 라운드 42
  news: { first: 90, every: [240, 420], dur: 180, mul: [1.10, 1.15], capMul: 3, supplyMul: 0.90, units: 8 },
  // 떠다니는 화물(근해 지도): 가끔 항로 위에 나타나 탭하면 금화(현재 항로 수익 goldSec초치)·가끔 물자. 2026-12-09 라운드 41
  flotsam: { every: [70, 140], life: 30, goldSec: 30, minGold: 40, supChance: 0.35 },
  // 계절·계절풍 (2026-12-09, 토론 문서 3차): 한 계절 = 실제 hours시간. 여름엔 북쪽으로 가는 구간이 빠르고(남풍) 겨울엔 남쪽(북풍)
  // 수확철 품목은 산지 사는 값 harvest배, 반대 철엔 off배
  season: { hours: 6, list: [
    { id: 'spring', name: '봄',   icon: '🌸', wind: 0,  harvest: 'silk' },
    { id: 'summer', name: '여름', icon: '☀️', wind: -1, harvest: null },
    { id: 'autumn', name: '가을', icon: '🍂', wind: 0,  harvest: 'pepper' },
    { id: 'winter', name: '겨울', icon: '❄️', wind: 1,  harvest: 'porcelain' },
  ], with: 1.2, against: 0.9, harvestMul: 0.85, offMul: 1.1 },
  // 간부(고용 선원) 2026-12-09: 자리 효과 = 능력치/100 × max. 급여 = 정산 차익 × wageRate × 능력치/100
  // 고용비 = 지금 수입 feeMin분치 × 능력치/100. 일한 시간 1시간마다 그 자리 능력치 +growPerHour
  // 배에 탄 선원 (2026-12-09 옛 동료 대신): 내 선원 전원(직책 + 선원실)이 원정에 함께 탐
  // 한 명마다 내구도 +hp, 포술 능력치 합 × fire 만큼 화력, gunsEvery명마다 현당 포 +1, 교역 능력치 합 × trade 만큼 교역 차익(선원실 인원만)
  // 포술장: 현당 포 +1 + floor(포술/gunnerGunsPer), 재장전 단계 = 포술/gunnerReloadPer
  aboard: { hp: 25, fire: 0.08, gunsEvery: 2, trade: 0.003, gunnerGunsPer: 40, gunnerReloadPer: 5 },
  officer: { afterQuest: 1, first: 20, refresh: 600, candidates: 3, stat: [20, 60], natBonus: 15, age: [18, 35],
    wageRate: 0.08, feeMin: 8, minFee: 200, growPerHour: 1,
    // 2026-12-09 주점 뽑기: 등급(확률·능력치 범위), 다시 둘러보기 비용 = max(rollMin, 근해 수입 rollIncomeMin분치) × rollGrowth^(이번 손님 뒤 돌린 횟수), 무료 갱신(refresh) 때 초기화
    grades: [{ id: 'common', name: '일반', stars: 1, p: 0.72, stat: [20, 60] }, { id: 'skilled', name: '숙련', stars: 2, p: 0.24, stat: [40, 75] }, { id: 'master', name: '명인', stars: 3, p: 0.04, stat: [60, 90] }],
    rollMin: 100, rollIncomeMin: 1.5, rollGrowth: 1.5, ageMax: 50, rosterMax: 8, // rosterMax = 자리에 없는 내 선원 최대 수
    // 나이: 일한 시간 hoursPerYear시간마다 한 살. peak살부터 성장 멈춤, decline살부터 능력치가 시간당 declinePerHour씩 떨어짐, retire살이면 은퇴(자리 빔)
    hoursPerYear: 12, peak: 45, decline: 55, declinePerHour: 1, retire: 65,
    posts: [
      { id: 'nav',    name: '항해사', icon: '🧭', stat: 'nav',   max: 0.2,  eff: '근해 항해 속도' },
      { id: 'purser', name: '회계사', icon: '📒', stat: 'trade', max: 0.5, eff: '교역 차익' },
      { id: 'gunner', name: '포술장', icon: '💥', stat: 'gun',   max: 0.3,  eff: '원정 화력' },
      { id: 'carpenter', name: '수리공', icon: '🔨', stat: 'fix', max: 0.012, eff: '원정 중 선체 수리 (초당 체력 %)' },
    ] },
  // 계약 게시판 (SPEC 2.5, 2026-12-09): 항구에 의뢰 3개. 받으면 기한(켜 둔 시간) 안에 산지에서 사서 그 항구에 qty만큼 팔기
  // 보상 = 지금 항로 수익 goldSec초치 × 크기, 물자, 상회 명성. 위험 해역을 제압할수록(bestLv) 큰 '위험 항로' 계약이 열림
  contract: { afterQuest: 3, first: 30, refresh: 600, offers: 3, goldSec: 100, minGold: 150, secPerLoad: 180, supplies: 2, risky: { minLv: 3, mulPerLv: 0.12, supplies: 4 } },
  upgrade: { goldBase: 300, goldGrowth: 2.0, suppliesBase: 2, suppliesPerLv: 2, maxLv: 20 }, // 2026-12-09 상한 10 → 20 (11부터는 비용이 매우 커서 끝없는 위험도용 긴 꼬리) // 2026-12-08: 80×1.6^lv → 300×2^lv (70분 만에 전부 최대가 되던 문제)
  crew: { slots: 3, officeSlots: 2, promoteGold: 500, promoteGrowth: 3, promoteSupplies: 8, maxLv: 5 }, // slots = 승선(원정) 자리, officeSlots = 상관(근해 교역) 자리 (2026-12-08). 승급 비용 = 금화 500×3^(Lv−1) · 물자 8×Lv (2026-12-08 여정 시뮬: 동료 승급이 너무 싸서 30분 만에 위험도 9)

  exp: {
    focus: { dmgMul: 1.5, reloadMul: 1.5, window: 0.3 },
    repairDelay: 2, scars: 12, // 수리공: 맞은 뒤 repairDelay초 뒤부터 수리. 배에 남는 파손 자국 최대 개수 (체력 비율만큼)
    playerSpeedMul: 0.75, // 2026-12-10 사용자: 전투에서 배가 너무 빠름 → 내 배 추진 ×0.75 (적도 데이터에서 ×0.75)
    arenaW: 720, arenaH: 1040, viewW: 360, viewH: 520, // 2026-12-10 전장 2배(화면 4장), 화면(view)은 그대로 한 화면 → 카메라가 내 배를 따라감. 구역 지형(360×520 기준)을 2×2로 이어 깔고 칸마다 좌우를 뒤집어 반복감을 줄임
    cam: { deadX: 48, deadY: 60, ease: 6, lead: 0.5 }, // 카메라: 가운데 데드존(반폭), 따라가는 빠르기, 진행 방향으로 앞을 보여 주는 정도(속도×초)
    duration: 100,           // 최대 원정 시간(초). 기함 격침 시 조기 완료 → 실제 1~1.5분
    flagshipAt: 55,          // 해적 기함 등장 시각 (또는 flagshipKills척 격침 시 더 일찍)
    flagshipKills: 8,
    noWavesWithFlag: true,   // 기함 등장 후엔 소형 해적선 증원 없음 (2026-12-08)
    // 위험도 (2026-12-08): 기함을 격침해 완료하면 다음 단계 개방. 적 내구도·피해 배율은 단계별 표(내 화력 성장 곡선에 맞춤:
    // 초반엔 강화·동료로 화력이 빨리 커지고 후반엔 완만해지므로 지수 대신 표), 보상 +15%/단계. 처음 제압한 단계마다 근해 '항로 안전도' +5%
    // 2026-12-09 끝없는 위험도: 표(1~10) 다음부터는 grow 배율로 이어짐 (11 이상은 안전도 +2%씩). max는 사실상 끝 없음
    threat: { max: 99, grow: { hp: 1.10, dmg: 1.05, rec: 1.05 }, safetyPerLvAfter: 0.02, hp: [1, 2.5, 6, 12, 18, 24, 29, 34, 40, 48], dmg: [1, 1.4, 1.9, 2.5, 3.1, 3.8, 4.5, 5.2, 6, 7], rewardPerLv: 0.15,
      // 권장 전투력 (G.State.power): 원정 봇(숙련 0.8)이 70% 넘게 이기는 전투력 근처 (최대 강화 ≈ 6,275). 사람 플레이로 다시 맞출 것
      recPower: [500, 950, 1400, 2100, 2900, 3800, 4500, 5000, 5500, 6000], safetyPerLv: 0.05 },
    shipR: 11,
    turnRate: 1.7,           // 선회 속도(rad/s) — 범선다운 느린 선회
    accel: 1.1, decel: 0.6,  // 가속·감속 반응(초당). 작을수록 묵직
    dash: { cd: 4, time: 0.5, speedMult: 2.2 },            // 회피(전속 기동): 짧은 무적 + 가속
    // 돛/노 (SPEC 3.4): 돛 속도 배율 = curve(진행 방향과 '바람이 불어 가는 방향' 사이 각도°). 0° = 바람을 등짐
    // 돛은 순풍 ×1.4, 맞바람 ×0.2. 노는 어느 방향이든 ×0.75 + 선회 1.6배·바람에 안 밀림
    sail: { oar: 0.75, oarTurn: 1.6, furlTime: 0.6, curve: [[0, 1.4], [40, 1.3], [80, 1.0], [110, 0.7], [140, 0.35], [180, 0.2]] },
    wind: { every: [16, 24], turnDeg: [50, 150], blend: 3, drift: 6 }, // 풍향 변화 주기(초)·회전 폭·전환 시간, 돛 편 배가 바람에 밀리는 속도
    swell: { push: 22, aimSpread: 2.2 },                   // 너울: 미는 힘, 안에서 쏘면 탄착 흩어짐 배율
    cannon: { seqGap: 0.11, halfArcDeg: 40, range: 210, ballSpeed: 240, spread: 9, splash: 14, flagPriority: 80 }, // flagPriority: 기함은 이만큼 더 가까운 것으로 쳐서 우선 조준 // 내 현측 포: 측면 조준각 ±40°, 사거리
    reefDmg: 6, bounce: 0.4,                               // 암초·연안 충돌: 피해, 튕김 후 남는 속도 비율
    waveEvery: 7, waveGrowSec: 30, maxAlive: 5,
    // 적: 측면을 내 쪽으로 돌려 현측 포격. 포탄은 쏘는 순간 내 위치로 날아가 떨어짐 (flight초 동안 낙하 원 예고)
    sloop:    { hp: 30,  r: 12, speed: 30, turn: 1.4, keepX: 120, keepY: 70,  shotEvery: 3.4, flight: 1.4, lead: 0.6, dmg: 12, blast: 18, range: 300, halfArcDeg: 55, balls: 1, gold: 20, supplies: 2 },
    // 돌격선(2026-12-09): 노 젓는 작은 갤리. 다가와 잠깐 멈칫(예고) 뒤 일직선으로 들이받음. 맞히면 자기도 부서짐(노획 없음). 위험도 minLv부터, 증원 중 chance 비율
    raider:   { hp: 16,  r: 10, speed: 46.5, turn: 2.0, ram: true, minLv: 3, chance: 0.3, chargeDist: 172.5, windup: 1.4, ramSpeed: 93.75, ramTime: 1.7, rest: 2.2, dmg: 22, gold: 15, supplies: 1 },
    flagship: { hp: 260, r: 20, speed: 21, turn: 0.9, keepX: 150, keepY: 110, shotEvery: 3.8, flight: 1.5, lead: 0.85, dmg: 16, blast: 20, range: 340, halfArcDeg: 60, balls: 3, spreadPx: 36, gold: 150, supplies: 10 },
    clear: { gold: 300, perIdleMin: 2, supplies: 10, firstMul: 2 }, // 기함 격침 완료 보너스(× 위험도 보상 배율): 금화 = 300 + 근해 분당 수익 × 3, 물자 10. 그 위험도 첫 제압이면 ×firstMul. 기함 없이 시간만 버티면 '탈출' = 노획물만
    daily: { goldMul: 1, supplies: 5 },     // 하루 첫 기함 격침: 보상 금화 +100%·물자 +5 (기기 날짜 기준). 2026-12-09 라운드 44
    barrel: { every: [12, 20], life: 18, max: 2, r: 9, gold: 8, supplies: 1 }, // 떠다니는 보급 통: 배로 지나가면 줍기 (격침 1척보다 조금 적게)
    fog: { minLv: 4, chance: 0.3, clear: 150 }, // 안개 원정: 내 배 주변 clear px 밖이 뿌옇게 (시야만, 수치 변화 없음)
    clearDelay: 1.0,                      // 기함 격침 후 결과창까지 (초)
    failKeep: 0.3,                        // 침몰(실패) 시 노획물 30%만 귀환
  },
};

// 조회용 색인
// 경도·위도 → 지도 0~1 좌표 (항구·해역·항로 경유점)
G.DATA.proj = (lon, lat) => { const g = G.DATA.geo; return { x: (lon - g.lon0) / (g.lon1 - g.lon0), y: (g.lat0 - lat) / (g.lat0 - g.lat1) }; };
for (const n of G.DATA.ports.concat(G.DATA.zones)) Object.assign(n, G.DATA.proj(n.lon, n.lat));
G.DATA.portById = {}; for (const p of G.DATA.ports) G.DATA.portById[p.id] = p;
for (const l of G.DATA.lanes) { // 경유점 포함 꺾은선(0~1 좌표)과 항해일(없으면 거리 기준: 1일 ≈ 3.1도)
  const A = G.DATA.portById[l.a], B = G.DATA.portById[l.b];
  const ll = [[A.lon, A.lat]].concat(l.via || [], [[B.lon, B.lat]]);
  l.pts = ll.map(([lo, la]) => G.DATA.proj(lo, la));
  if (!l.days) { let d = 0; for (let i = 1; i < ll.length; i++) d += Math.hypot(ll[i][0] - ll[i - 1][0], ll[i][1] - ll[i - 1][1]); l.days = Math.max(2, Math.round(d / 3.1)); }
}
G.DATA.shops = [
  { id: 'clothes', icon: '👘', name: '의류점', style: '꼼꼼형' },
  { id: 'cloth', icon: '🧵', name: '비단포목점', style: '수량 중시형' },
  { id: 'spice', icon: '🌶️', name: '향신료상', style: '과감형' },
  { id: 'craft', icon: '🏺', name: '도자기·공예점', style: '꼼꼼형' },
  { id: 'food', icon: '🍵', name: '차·식료품점', style: '수량 중시형' },
  { id: 'medicine', icon: '🌿', name: '약재·인삼상', style: '꼼꼼형' },
  { id: 'metal', icon: '⚒️', name: '무기·금속상', style: '수량 중시형' },
  { id: 'luxury', icon: '💎', name: '보석·사치품상', style: '과감형' },
  { id: 'wares', icon: '🧺', name: '잡화점', style: '과감형' },
];
const originalShopGoods = {
  clothes: 'silk_robe kosode',
  cloth: 'silk dye cotton ramie embroidered_cover painted_cotton',
  spice: 'pepper clove cinnamon nutmeg',
  craft: 'porcelain lacquer ryukyu_lacquer',
  food: 'rice fish tea',
  medicine: 'incense ginseng camphor benzoin',
  metal: 'metal katana sulfur',
  luxury: 'silver sapphire',
  wares: 'paper resin sappanwood beeswax deerskin',
};
const iberianClothes = 'velvet_doublet lace_collar felt_hat leather_boots';
const nationalClothes = {
  joseon: 'jeogori joseon_robe gat manggeon hanbok_vest',
  japan: 'kosode hakama haori geta',
  ming: 'silk_robe ming_jacket ming_bijia ming_shoes',
  ryukyu: 'bingata_robe basho_robe ryukyu_robe ryukyu_silk_wrap',
  daiviet: 'ao_giao_linh non_la ao_vien_linh daiviet_sash',
  siam: 'pha_nung siam_sarong siam_sash siam_shoulder_cloth',
  malay: 'sarong songket_wrap kebaya malay_silk_sarong',
  banten: 'batik kebaya javanese_headcloth sarong',
  aceh: 'sarong songket_wrap kebaya aceh_headcloth',
  brunei: 'malay_silk_sarong songket_wrap kebaya sarong',
  calicut: 'dhoti sari chintz_shawl goa_shawl',
  kotte: 'ceylon_sarong ceylon_jacket ceylon_wrap dhoti',
  portugal: iberianClothes,
  spain: iberianClothes,
  ternate: 'ternate_wrap ternate_headcloth ternate_tunic sarong',
};
G.DATA.goodById = {};
for (const g of G.DATA.goods) G.DATA.goodById[g.id] = g;
for (const [shop, ids] of Object.entries(originalShopGoods)) {
  for (const id of ids.split(' ')) G.DATA.goodById[id].shop = shop;
}
for (const port of G.DATA.ports) {
  const { origin, relay, imports, rare, restricted } = G.DATA.commerce[port.id];
  port.supply = {};
  for (const [kind, goods] of [['origin', origin], ['relay', relay], ['import', imports]]) {
    for (const id of (goods || '').split(' ').filter(Boolean)) port.supply[id] = kind;
  }
  const clothes = nationalClothes[port.nation];
  port.nationalClothes = clothes.split(' ');
  // 이베리아 복식은 마카오·고아·마닐라에서 본국 물품을 중계한다.
  for (const id of port.nationalClothes) port.supply[id] = clothes === iberianClothes ? 'relay' : 'origin';
  port.rareBuyers = rare || {};
  port.restricted = restricted || [];
  port.shops = G.DATA.shops.filter(shop =>
    Object.keys(port.supply).some(id => G.DATA.goodById[id].shop === shop.id));
}

// 기존 업종에 가까운 산지의 물품을 들여온다. 금제와 희귀 매입 전용 품목은 제외한다.
for (const port of G.DATA.ports) {
  const sources = G.DATA.ports.filter(other => other !== port).sort((a, b) =>
    Math.hypot(a.lon - port.lon, a.lat - port.lat) - Math.hypot(b.lon - port.lon, b.lat - port.lat));
  for (const shop of port.shops) {
    const available = id => !port.restricted.includes(id) && !Object.hasOwn(port.rareBuyers, id);
    const local = Object.keys(port.supply).filter(id => G.DATA.goodById[id].shop === shop.id && available(id));
    if (shop.id === 'clothes') {
      const imports = new Set(sources.flatMap(source => source.nationalClothes
        .filter(id => {
          const good = G.DATA.goodById[id];
          return !port.supply[id] && available(id) && good.base >= 30 && good.grade !== 'common';
        })
        .sort((a, b) => G.DATA.goodById[b].base - G.DATA.goodById[a].base)));
      for (const id of [...imports].slice(0, 2)) port.supply[id] = 'import';
      continue;
    }
    const target = Math.max(6, Math.min(8, local.length + 4));
    const imports = new Set(sources.flatMap(source => Object.keys(source.supply)
      .filter(id => source.supply[id] === 'origin' && G.DATA.goodById[id].shop === shop.id
        && !port.supply[id] && available(id) && G.DATA.goodById[id].expansion)));
    // 유럽산 시계나 유리처럼 지도 밖에서 들어오는 물품도 중계항을 통해 공급한다.
    for (const source of sources) {
      for (const id of Object.keys(source.supply)) {
        if (source.supply[id] === 'relay' && G.DATA.goodById[id].shop === shop.id
          && !port.supply[id] && available(id) && G.DATA.goodById[id].expansion) imports.add(id);
      }
    }
    for (const id of [...imports].slice(0, Math.max(0, target - local.length))) port.supply[id] = 'import';
  }
  for (const g of G.DATA.goods) {
    if (!g.expansion) continue;
    const supply = port.supply[g.id];
    const importPrice = g.shop === 'clothes' ? 1.2 : 0.93;
    port.price[g.id] = port.rareBuyers[g.id] ??
      (supply === 'origin' ? 0.6 : supply === 'relay' ? 0.75 : supply === 'import' ? importPrice : 1);
  }
}

G.DATA.zoneById = {}; for (const z of G.DATA.zones) G.DATA.zoneById[z.id] = z;
G.DATA.nationById = {}; for (const n of G.DATA.nations) G.DATA.nationById[n.id] = n;
G.DATA.crewById = {}; for (const c of G.DATA.crew) G.DATA.crewById[c.id] = c;

// ── 원정 중 동료 한마디 (연출용, 승선 동료 중 한 명이 말함 / 승선 동료가 없으면 갑판장) ──
// 상황: start 출항 · flag 기함 출현 · low 내구도 30% 이하 · kill3 3척째 격침 · flagdown 기함 격침
G.DATA.lines = {
  _:      { start: '돛 올려라! 출항이다!', flag: '기함이다! 옆구리를 내주지 마!', low: '배가 버티질 못합니다!', kill3: '좋아, 기세를 몰아라!', flagdown: '기함이 가라앉는다!' },
  bau:    { start: '포탄은 넉넉히 실었수다!', flag: '저 큰 놈, 내가 맞혀 보겠수!', low: '구멍 막는 중이우!', kill3: '하나 더! 장전 완료!', flagdown: '봤수? 한 방이우!' },
  luis:   { start: '바람이 좋군. 칼이 근질거려.', flag: '대장이 납셨군. 정중히 모시지.', low: '선장, 잠시 물러서!', kill3: '셋. 아직 몸풀기야.', flagdown: '깔끔한 승부였다.' },
  heuksu: { start: '이 바다는 내 손바닥 안이다.', flag: '옛 두목의 배로군… 침몰시켜 주지.', low: '암초 뒤로 숨어!', kill3: '해적질도 이젠 끝이다.', flagdown: '이걸로 빚은 갚았다.' },
};

// ── 내 배 급수: 함선 강화 합(선체+대포+돛+화물칸)으로 개장. 외형은 G.Render.myLook ──
G.DATA.shipTiers = [
  { name: '쌍돛 범선', at: 0,  desc: '작고 빠른 연안 상선' },
  { name: '브리그',    at: 8,  desc: '윗돛을 단 쌍돛 전투 상선 · 노 5쌍' },
  { name: '갤리언',    at: 18, desc: '돛대 셋에 높은 고물 성채를 올린 대형 범선' },
  { name: '대형 기함', at: 30, desc: '금빛 장식과 문장을 단 함대의 얼굴' },
];
G.DATA.shipTier = s => { const sum = s.ship.hull + s.ship.cannon + s.ship.sail + s.ship.hold; let t = 0; G.DATA.shipTiers.forEach((x, i) => { if (sum >= x.at) t = i; }); return t; };

// ── 근해 지도에서 상관 동료(상인) 한마디: 정산 때 가끔 (40~70초에 한 번) ──
// good 큰 이익 · sat 수요가 바닥(같은 물건을 너무 많이 팜) · loss 손해 · idle 그 밖
G.DATA.mapLines = {
  _:      { good: '이번 항차는 짭짤합니다, 선장!', sat: '여기선 이 물건 값이 바닥입니다. 항로를 바꿔 보시죠', loss: '밑지고 팔았습니다…', idle: ['순풍입니다. 다음 항구로!', '장부 정리 끝났습니다'] },
  jinseo: { good: '장부가 웃고 있습니다!', sat: '같은 물건만 팔면 값이 떨어져요. 추천 항로를 보세요', loss: '이번 건은 손해… 다음엔 만회하죠', idle: ['계산은 제게 맡기세요', '항구세까지 다 챙겼습니다'] },
  aya:    { good: '단골들이 줄을 섰어요!', sat: '이 항구는 물건이 넘쳐요. 다른 데로 가요', loss: '오늘은 시세가 안 좋네요', idle: ['말라카 후추 냄새가 그립네요', '나가사키 상인들이 우릴 기다려요'] },
};

// ── 명성 칭호 (2026-12-09 라운드 43) ── 기록이 쌓이면 칭호가 오름 (오를 때 한 번 보상: 근해 수익 2분치 금화 + 물자 단계×3, 능력치 없음)
// 목록 순서 = 오르는 순서. 조건을 만족한 마지막 칭호가 지금 칭호
G.DATA.titles = [
  { name: '견습 선장',        hint: '',                          ok: s => true },
  { name: '근해 상인',        hint: '교역 차익 5천',             ok: s => s.stats.tradeProfit >= 5000 },
  { name: '해적 사냥꾼',      hint: '해적선 20척 격침',          ok: s => (s.stats.sunk || 0) >= 20 },
  { name: '남중국해 수호자',  hint: '위험도 5 제압',             ok: s => G.DATA.bestLv(s) >= 5 },
  { name: '거상',             hint: '교역 차익 20만',            ok: s => s.stats.tradeProfit >= 200000 },
  { name: '대제독',           hint: '위험도 10 제압',            ok: s => G.DATA.bestLv(s) >= 10 },
  { name: '바다의 전설',      hint: '위험도 15 제압',            ok: s => G.DATA.bestLv(s) >= 15 },
];
G.DATA.bestLv = s => Math.max(0, ...Object.values(s.zoneLv || {}));
G.DATA.title = s => { let t = 0; G.DATA.titles.forEach((x, i) => { if (x.ok(s)) t = i; }); return t; };

// ── 업데이트 소식 (이전 저장으로 들어올 때 한 번). 내용을 바꾸면 ver를 올림 ──
G.DATA.notes = {
  ver: 6, // 2026-12-09 (2: 계약 게시판, 3: 간부, 4: 선원 고용·파손·랭킹, 5: 새 화풍, 6: 동료→선원 통합)
  items: [
    '<b>⚓ 선원 하나로</b>: 예전 동료(영입·승급·상관·승선)는 없어지고 주점 선원으로 합쳤어요. 고용한 선원은 모두 배에 타서 내구도·화력·포 수를 올리고, 직책에 앉히면 그 능력이 더 크게 들어가요',
    '<b>🎨 새 화풍</b>: 항구·주점이 로우폴리 쿼터뷰로, 해전 폭발·포연도 새 그림으로 바뀌었어요. 선원도 입체 캐릭터 (머리·몸·옷·모자·수염이 랜덤, 나이 들면 머리가 세고 허리가 굽어요)',
    '<b>🍺 주점</b>: [함대] 탭에서 선원을 고용해 항해사·회계사·포술장·🔨수리공 자리에 앉히세요. 등급·나이·생김새가 랜덤, 마음에 안 들면 🎲 다시 둘러보기. 나이가 들면 늙고 65세에 은퇴',
    '<b>💥 해전</b>: 포가 한 문씩 연달아 나가고, 맞은 배는 구멍·연기·불이 나며 돛이 찢기고 돛대가 꺾여요. 수리공이 고쳐요',
    '<b>🏆 주간 랭킹</b>과 <b>☁ 클라우드 저장</b>: [항해 일지] 탭 · 설정에서 구글 계정 연결',
    '<b>📜 계약 게시판</b>: [항해] 탭에서 의뢰를 받아 기한 안에 배달하면 금화·물자·<b>상회 명성</b>. 위험도 3을 제압하면 ⚔️ 위험 항로 계약',
    '<b>계절</b>이 실제 6시간마다 바뀌어요. 여름엔 북쪽, 겨울엔 남쪽 항해가 빠르고(계절풍), 수확철 특산품은 산지에서 싸요',
    '근해 지도에 가끔 <b>떠다니는 화물</b>이 떠요. 탭해서 주우세요',
    '<b>항구 소문</b>: 몇 분마다 한 항구에서 한 품목이 3분간 비싸게 팔려요 (지도에 금빛 고리)',
    '<b>항구 우호도</b>: 한 항구에 많이 팔수록 그 항구 값이 ★마다 +2%',
    '원정에 <b>보급 통</b>이 떠요. 배로 지나가면 주워요. 하루 첫 기함 격침은 금화 ×2',
    '위험도 4부터 가끔 <b>짙은 안개</b>. 해적 기함도 더 웅장해졌어요',
    '위험도는 10 다음에도 계속, 함선 강화는 20까지. 항해 일지에 <b>명성 칭호</b>',
  ],
};

// ── 해적 도감 (처음 만날 때 원정 화면에 한 번 안내, 항해 일지에 목록) 2026-12-09 라운드 54 ──
G.DATA.foes = {
  sloop:    { name: '소형 해적선', tip: '' }, // 첫 원정 안내 창이 이미 설명함
  raider:   { name: '돌격선', tip: '붉은 점선이 보이면 옆으로 비키거나 💨회피!' },
  flagship: { name: '해적 기함', tip: '' },   // '해적 기함 출현!' 배너가 따로 있음
};
