// Original cut-paper field companions. All geometry and colours are local constants:
// no user text is interpolated, no browser IDs, external images, or font requests.
const ink = '#112d3b', cream = '#fff6db', sun = '#ffd25b', coral = '#ef6246';
const path = (d, fill = 'none', stroke = 'none', width = 0) =>
  '<path d="' + d + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + width + '"/>';
const oval = (cx, cy, rx, ry, fill, stroke = 'none', width = 0) =>
  '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + rx + '" ry="' + ry + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + width + '"/>';
const dot = (x, y, r, color, stroke, weight) => oval(x, y, r, r, color, stroke, weight);
const outline = (d, fill, w = 3.2) => path(d, fill, ink, w);
const line = (d, color = ink, w = 3) => path(d, 'none', color, w);
const at = (x, y, scale, shape) => '<g transform="translate(' + x + ' ' + y + ') scale(' + scale + ')">' + shape + '</g>';
const repeat = (size, draw) => Array.from({length: size}, (_, i) => draw(i)).join('');
const svg = (view, content) => '<svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
  view + '" stroke-linecap="round" stroke-linejoin="round">' + content + '</svg>';
const star = (x, y, s, color = cream) => at(x, y, s, path('M0-10Q1-1 8 0Q1 1 0 10Q-1 1-8 0Q-1-1 0-10', color));
const eye = (x, y, size = 1) => at(x, y, size,
  oval(0, 0, 8, 10, ink) + dot(-2.2, -3.2, 3.2, 'white') + dot(2.4, 3.6, 1.4, '#a2ddd5'));
const cloud = (x, y, size = 1, color = cream) => at(x, y, size,
  path('M0 0Q0-8 16-8C25-8 23-25 43-25Q54-25 60-15Q77-19 80-8Q107-9 111 0Z', color) +
  line('M24 7H79M86 7H91', color, 3));

function lemur() {
  const tail = 'M96 143C183 169 178 59 155 26';
  return line(tail, ink, 26) + line(tail, '#425765', 19) +
    line('M118 146Q122 146 126 145M151 132L155 127M164 104L165 96M165 70L164 63M159 40L156 30', cream, 16) +
    outline('M44 145Q39 111 60 100L102 100Q123 112 121 150L54 150Z', '#637783') +
    oval(83, 133, 22, 23, cream) +
    oval(55, 152, 18, 9, ink) + oval(110, 152, 18, 9, ink) +
    outline('M63 106Q33 115 24 96L16 100Q25 134 54 133', '#556572') +
    oval(20, 98, 9, 10, ink) + line('M15 94L11 87M22 94V84M25 97L32 92', ink, 5) +
    outline('M91 110Q125 103 141 117L130 122L136 132Q102 131 91 110Z', coral) +
    outline('M48 99L55 120L83 131L113 110L108 96Z', coral) +
    path('M60 106L85 125L109 106', '#af362d') +
    outline('M79 119l11-3-3 13Z', sun, 2) +
    oval(36, 57, 19, 21, '#778995', ink, 3.5) + oval(128, 57, 19, 21, '#778995', ink, 3.5) +
    dot(36, 57, 11, '#f2b292') + dot(128, 57, 11, '#f2b292') +
    outline('M30 74Q23 50 53 34L48 25Q63 23 72 27L78 15L88 26L100 20L99 30Q133 37 135 73L142 79L132 82L135 88Q115 110 82 110Q45 111 29 89L33 84L24 79Z', '#e3ece6') +
    path('M30 74Q29 42 61 34Q82 33 82 69Q103 19 127 51L131 58Q119 43 107 52L77 82Q60 29 30 74Z', '#8e9da4') +
    oval(60, 74, 20, 21, '#344452') + oval(103, 74, 20, 21, '#344452') +
    dot(59, 73, 14, sun) + dot(102, 73, 14, sun) + eye(58, 73) + eye(101, 73) +
    oval(80, 95, 21, 12, cream) + outline('M71 88Q79 84 89 88Q82 99 79 96Z', ink, 1.5) +
    line('M80 96Q78 101 73 99M80 96Q85 101 89 98', ink, 2.2) +
    oval(114, 129, 10, 14, ink);
}

function ray() {
  return line('M86 119Q108 162 150 142Q166 135 170 150', ink, 4) +
    outline('M59 60Q60 45 47 44Q51 56 41 61Q33 65 21 51L7 35Q6 86 41 106Q77 128 90 135Q106 124 144 106Q172 92 174 37L162 53Q144 71 137 59Q131 51 135 43Q121 44 120 60Q89 46 59 60Z', '#298dba', 3.6) +
    path('M14 61Q39 78 53 71Q44 90 65 117Q22 100 14 61M167 61Q152 82 130 72Q133 94 111 118Q160 98 167 61', '#135b91') +
    path('M42 96Q54 63 89 79Q124 61 139 96Q120 117 90 132Q58 119 42 96', '#c5f6ef') +
    path('M53 98Q64 82 78 88Q105 80 125 98Q109 123 90 131Q65 118 53 98', '#fff9e5') +
    line('M54 104L63 110M53 98L62 104M125 104L116 110M126 98L117 104', '#317997', 2.5) +
    eye(65, 83, .91) + eye(110, 83, .91) +
    line('M79 97Q87 107 98 97', ink, 3) +
    oval(51, 92, 6, 3, '#fc9b82') + oval(123, 92, 6, 3, '#fc9b82') +
    dot(26, 74, 4.5, '#8ddde4') + dot(34, 84, 3.5, '#8ddde4') + dot(153, 74, 4.5, '#8ddde4') + dot(145, 84, 3.5, '#8ddde4') +
    outline('M64 54L50 37Q48 23 71 20Q97 16 111 30L101 53Z', cream) +
    outline('M61 47Q80 37 104 44L101 55Q79 50 64 58Z', '#234d7b') +
    outline('M60 53L46 58Q38 66 66 65L102 55Q83 48 60 53Z', '#2c5888') +
    dot(79, 34, 7, sun, ink, 2) + line('M76 34H82M79 31V37', ink, 1.7) +
    dot(148, 26, 8, '#b8edea', '#296d9f', 2) + dot(155, 11, 3, '#fff3cf');
}

function swift() {
  return outline('M80 130Q60 148 24 164L44 141L14 145Q49 119 51 110Z', '#134862') +
    outline('M92 123Q117 87 169 62Q160 84 145 94L161 91Q152 109 132 114L141 117Q119 133 92 123Z', '#235572') +
    path('M112 108L156 76L141 94L149 94L125 109', '#79d5dc') +
    outline('M49 123Q29 95 59 56Q91 24 125 61Q148 102 114 130Q88 144 49 123Z', '#2d6886') +
    path('M60 93Q87 76 100 83Q117 64 132 76Q139 122 104 132Q67 130 60 93', cream) +
    outline('M75 95Q51 82 10 69Q14 84 22 91L11 89Q16 103 36 109L25 112Q38 130 70 115Z', '#245274') +
    path('M23 81L58 100L25 94L41 108L58 110L62 101Z', '#82dbe4') +
    outline('M72 99Q39 93 26 70L13 69L18 60L34 60Q51 80 78 83Z', coral) +
    outline('M64 87Q99 106 133 86L128 101Q98 116 65 98Z', '#f77548') +
    eye(91, 77, .77) + eye(122, 74, .73) +
    outline('M98 85L112 78L128 85L109 94Z', sun, 2.5) +
    path('M105 88L122 86L109 92', '#ef8b27') +
    outline('M50 72Q43 26 76 19Q108 10 128 39L136 59Q117 47 82 64L69 81Q49 91 50 72Z', '#ae593e') +
    line('M55 56Q84 39 130 43', '#5f342e', 7) +
    dot(85, 49, 18, sun, ink, 3) + dot(122, 44, 16, sun, ink, 3) +
    dot(85, 49, 12, '#5bc4da', ink, 2) + dot(122, 44, 10, '#5bc4da', ink, 2) +
    line('M78 53L88 42M117 47L124 39', cream, 4) +
    outline('M67 125L123 113L129 143L74 155Z', cream) +
    line('M68 126L100 137L122 115', ink, 2) + dot(100, 136, 5.5, coral, ink, 2) +
    line('M76 122L77 128M83 120L84 127M111 115L112 121M117 114L118 120', '#f3a139', 4);
}

function mole() {
  const hat = '#ffd345';
  return outline('M37 145Q34 93 55 76L124 76Q151 104 141 146Z', '#3a4454') +
    outline('M49 125L65 118L90 136L117 117L134 135L130 160H54Z', '#337c9b') +
    oval(88, 88, 53, 44, '#4b5360', ink, 3) +
    oval(89, 104, 35, 25, '#f2cfac') +
    eye(68, 87, .87) + eye(109, 87, .87) +
    line('M38 99L18 91M37 105L14 107M139 98L155 90M139 104L161 106', ink, 2.5) +
    oval(88, 100, 17, 12, '#e37769', ink, 3) + oval(83, 97, 6, 3, '#ffd9be') +
    line('M89 113Q83 119 78 116M89 113Q96 118 101 113', ink, 2.6) +
    outline('M36 64Q38 20 86 18Q138 15 142 62L152 65L151 75Q86 65 26 75L25 66Z', hat) +
    path('M105 24Q128 36 128 58H137Q133 35 105 24', '#e9972c') +
    outline('M73 56L75 18Q92 12 103 18L105 56Z', hat) +
    line('M36 63Q81 54 141 62', '#a96e27', 3) +
    dot(89, 52, 18, '#2b4456', ink, 3.5) + dot(89, 52, 12, '#c9f4f4') +
    line('M83 53L90 45', 'white', 5) +
    outline('M20 121L158 142L154 166L16 145Z', '#ffd671') +
    repeat(14, i=>line('M' + (27+9.4*i) + ' ' + (122.2+1.43*i) + 'l-1.3 ' + (i%2 ? 6 : 11), ink, 1.8)) +
    oval(38, 126, 16, 13, '#ce966f', ink, 3) + oval(141, 141, 16, 13, '#ce966f', ink, 3) +
    repeat(3, i=>line('M'+(30+i*8)+' 132l-1 8M'+(133+i*8)+' 146l-1 8',cream,4));
}

function owl() {
  return outline('M42 143Q24 118 35 79L26 30L53 42Q82 18 123 41L152 29L142 75Q152 121 137 144Z', '#346d66') +
    path('M52 51Q76 43 89 71Q98 43 129 51L125 104Q81 135 55 103Z', '#e9b46b') +
    path('M38 91Q43 109 55 116L63 106Q53 122 56 138Q32 125 38 91M138 94Q135 109 120 116L115 108Q124 123 119 138Q146 125 138 94', '#78b09a') +
    dot(62, 80, 26, cream, ink, 3.5) + dot(117, 80, 26, cream, ink, 3.5) +
    eye(63, 81, 1.3) + eye(116, 81, 1.3) +
    line('M34 77L25 75M145 77L154 74M86 77Q89 72 93 77', ink, 4) +
    outline('M79 94Q91 85 100 94L89 108Z', sun, 2.4) +
    outline('M29 119L34 150L90 165L143 150L149 119L88 130Z', '#c75637') +
    outline('M37 110L41 143Q79 145 90 157Q100 145 137 143L141 110Q109 108 90 124Q66 109 37 110Z', cream) +
    line('M90 125V154M47 120L70 125M48 129L78 135M102 129L130 120M102 137L129 128', '#b98965', 2) +
    path('M111 119L120 115L117 136L114 131L109 136Z', coral) +
    oval(38, 128, 10, 13, '#7ba796', ink, 3) + oval(142, 128, 10, 13, '#7ba796', ink, 3) +
    star(124, 26, 1.1, sun) + star(96, 17, .68, '#ffb344');
}

const sky = color => path('M0 0H720V260H0Z', color);
const flag = (x, y) => at(x, y, 1, line('M0 0V-28', ink, 3) + outline('M1-27L23-21L1-15Z', coral, 1.6));
const palm = (x, y, size) => at(x, y, size,
  path('M-3 0Q-5-26 7-49Q1-24 6 0Z', '#245b51') +
  path('M7-45Q-12-47-21-26Q-1-31 7-45Q-7-35 5-18Q15-36 7-45Q26-43 35-30Q33-52 7-45Q-2-71-21-61Q2-54 7-45Q18-60 39-55Q19-75 7-45Z', '#26644a'));

function peaks() {
  return sky('#ffdc94') + dot(220, 91, 64, '#ffefaf') + dot(220, 91, 45, '#fff5cb') +
    cloud(78, 70, .83) + cloud(369, 43, .6) + cloud(614, 60, .87) +
    path('M0 168L86 78L165 166L299 52L378 131L413 94L498 158L556 95L662 139L720 86V260H0Z', '#84b78a') +
    path('M227 112L299 52L274 115L253 129L235 144H166Z', '#659c72') +
    path('M0 84Q66 120 102 126L149 127L187 139L257 103L291 104L334 139L379 126L419 158L493 142L551 158L720 111V260H0Z','#3d8d6a') +
    path('M106 131L158 132L166 208L96 208Z','#97e3d1') +
    line('M115 140L115 164M128 138L125 184M153 153L151 174',cream,4) +
    path('M0 164L95 181L160 174L212 199L293 165L335 161L395 185L467 175L532 206L720 160V260H0Z','#1b6751') +
    path('M0 227L130 211L185 218L289 202L392 219L483 201H690L720 212V260H0Z','#84b653') +
    path('M0 256Q79 224 192 232Q334 235 390 216L486 218Q378 258 214 252L181 260H0Z', '#edd077') +
    at(293, 56, .87,
      outline('M-25 2V-12Q-25-37 0-37Q25-37 25-12V2Z', '#fff0bd', 2.6) +
      path('M-6-35Q4-27 4-10H15Q15-24 1-36Z', '#509887') +
      line('M-26-10H26', ink, 3) + outline('M0-16L31-35L36-25L1-12Z', '#3d6575', 2.6) +
      line('M30-36L37-24', ink, 3.5)) +
    flag(73, 123) + flag(221, 130) + flag(395, 178) +
    palm(33, 217, 1.66) + palm(58, 223, 1.09) + palm(428, 214, .88) +
    oval(579, 229, 108, 11, '#569150') + star(347, 20, .8) + star(352,32,.4);
}

function lagoon() {
  return sky('#a9dce6') + dot(190, 86, 65, '#ffe2ac') + dot(190, 86, 38, '#fff4ce') +
    cloud(44, 49, .85) + cloud(312, 72, .9) + cloud(592, 62, .5) +
    path('M0 129L95 116L151 137L283 124L353 128L420 111L524 132H720V260H0Z', '#5dabbd') +
    path('M0 143Q86 132 161 147Q271 168 401 143T720 152V260H0Z', '#3589a4') +
    path('M0 171Q87 182 190 173T362 176T533 169T720 172V260H0Z', '#2f729a') +
    line('M55 160H108M146 159H174M198 179H231M132 190H178M391 163H448M426 169H437', '#b9f1e7', 4) +
    at(289, 140, 1, outline('M-24 5L-15-72H15L27 5Z', cream) +
      path('M-17-55H16L19-34H-19ZM-21-16H21L24 0H-23Z', '#e4664b') +
      outline('M-21-76H21V-68H-21Z', '#2a4755') +
      outline('M-13-77V-99H13V-77Z', sun) +
      outline('M-20-99L0-114L20-99Z', '#de674b') +
      line('M0-114V-120',ink,3.2) + dot(0,-49,5,ink) + line('M0-17V-4', ink, 8)) +
    path('M211 152L235 129L262 133L273 126L305 132L328 115L347 137L373 146L389 156Z','#305771') +
    at(85, 145, .72, outline('M-35-11H34L25 3H-24Z',coral) +
      line('M4-11V-74') + outline('M-31-19L-2-66V-19Z',cream,2.4) + outline('M11-19V-60L34-19Z',sun,2.4)) +
    line('M406 40Q415 34 424 46Q431 33 443 34M455 65Q463 61 469 70Q476 59 485 60', '#286584', 3) +
    path('M0 211Q100 217 162 226Q258 238 349 215Q417 201 480 221T720 203V260H0Z','#135273') +
    at(26,258,1.3, line('M0 0V-32L-9-44M0-21L14-34V-53M14-41L25-48', '#ef8376', 8)) +
    at(82,258,.87,line('M0 0V-32L-9-44M0-21L14-34V-53M14-41L25-48','#ffb96a',9)) +
    repeat(5, i=>dot(125+i*56,198+(i%3)*15,i+3,'none','#96e2dc',2)) +
    oval(576,230,92,8,'#2e6d8a') + star(363,187,.78) + star(380,193,.47);
}

function skyPost() {
  return sky('#85d4d8') + dot(320,92,66,'#c7e9d8') + dot(320,92,49,cream) +
    cloud(16, 94, .85) + cloud(382, 70, .74) + cloud(636, 138, .62) +
    path('M0 198L61 128L112 181L170 119L239 168L277 137L357 201L412 154L483 208L541 177L656 201L720 164V260H0Z','#529eb2') +
    path('M0 204L74 184L159 212L230 180L291 215L403 176L510 221L627 201L697 207L720 198V260H0Z','#28647e') +
    at(146,69,.85,
      outline('M0 63C-70-15-33-70 9-54C43-52 67 0 0 63Z','#de6942') +
      path('M0 62C-41-6-29-47 2-54C27-43 33-10 0 62Z','#fbd576') +
      path('M-3 53Q-20-12-1-53Q12-16-3 53Z',cream) +
      line('M-7 54L-8 77M8 54L7 77') + outline('M-13 73H13L10 88H-10Z','#bf7447')) +
    at(357, 196, .93, outline('M-11 0V-54H12V0', cream) +
      outline('M-21-51L-29-76H29L21-51Z','#3e8395') +
      line('M-33-77H33M-8-76L-5-53M7-76L5-53M0-77V-106',ink,4) +
      outline('M0-106L37-98L37-89L0-91Z',coral,2.3) + path('M9-103L17-102V-92H9ZM25-100L30-99V-91L25-92Z',cream)) +
    '<g stroke-dasharray="6 9">' + line('M8 17C89 12 70 170 184 173Q252 173 253 110C254 68 200 98 220 132Q269 198 441 104', cream, 3) + '</g>' +
    outline('M413 98L465 90L434 124L433 111Z', cream,2.3) + line('M433 111L465 90',ink,1.6) +
    cloud(-80,250,2.68) + cloud(86,263,2.26) + cloud(356,248,2.55) + cloud(566,260,2.78) +
    star(185, 90, .95) + star(199, 98, .5);
}

function mine() {
  const crystal = (x,y,s,color) => at(x,y,s,
    outline('M-13 0L-19-40L-5-62L13-44L12-5Z',color,2.5) +
    path('M-5-59L-4-32L-17-39Z',cream) + path('M-4-32L11-42L10-6L-2-2Z','#297fa1') +
    line('M-17-39L-4-32L12-43M-4-31L-2-3','#a9fbf4',1.8));
  return sky('#73bac8') +
    repeat(18,i=>line('M'+(i*40)+' 0v260','#90d5d9',1.5)) +
    repeat(7,i=>line('M0 '+i*40+'h720','#90d5d9',1.5)) +
    path('M0 0H720V121L644 84L568 104L526 59L461 36L377 93L339 45L255 61L221 40L173 73L103 64L62 131L0 162Z','#236181') +
    path('M0 0H720V76L627 31L535 46L469 16L437 38L399 28L374 56L328 17L245 35L218 16L169 50L93 36L28 103L0 114Z','#133e65') +
    path('M0 187L109 157L174 181L230 147L334 173L400 137L478 166L597 143L720 165V260H0Z','#327da0') +
    path('M0 227L108 207L171 219L260 199L367 220L478 185L553 214L643 190L720 202V260H0Z','#174569') +
    path('M204 193L268 184L386 202L298 222L470 260H351L255 227L315 203Z','#58cfe3') +
    path('M433 228L487 205L608 211L700 196L720 196V260H422Z','#2e6083') +
    at(167,114,1.12, line('M-36 80L-31 4H31L36 80','#173b4e',12) +
      line('M-36 80L-31 4H31L36 80','#d8754e',7) +
      outline('M-44-6H44V7H-44Z','#f8c46f',2.5) +
      line('M0 7V20') + outline('M-9 20H9L12 39H-12Z',sun,2.5) + dot(0,30,4,cream)) +
    crystal(40,221,1.1,'#58dfd8') + crystal(64,239,.73,'#83eaca') +
    crystal(400,199,1.2,'#90ece3') + crystal(420,211,.62,'#57d5da') +
    oval(583,233,99,10,'#0e3957') + star(74,161,1.2) + star(368,146,.92) + star(379,135,.54);
}

function archive() {
  const books = (x,y,count) => at(x,y,1, repeat(count, i=>{
    const height=25 + (i*37)%25, w=15;
    return at(i*18,0,1,path('M0 0V-'+height+'H'+w+'V0Z',['#aa6b48','#93ad7a','#dfa456','#b5775d','#67988e'][i%5]) +
      line('M3-6H12M3 '+(6-height)+'h9','#edd493',2));
  }));
  return sky('#246055') +
    path('M0 0H135V220H0ZM406 0H720V220H406Z','#163e40') +
    repeat(4, i=>books(2,38+i*54,7) + books(415,38+i*54,17) +
      line('M0 '+(43+i*54)+'H135M406 '+(43+i*54)+'H720','#925436',9)) +
    line('M135 0V215M405 0V215','#bb8452',9) +
    outline('M168 205V112A101 101 0 0 1 370 112V205Z','#112f47',6) +
    dot(254,78,45,'#ffc966') + dot(268,65,41,'#112f47') +
    star(302,51,.84) + star(318,75,.43) + star(206,77,.61) + star(323,104,.82) +
    path('M171 174L203 157L237 182L285 142L332 165L368 151V206H171Z','#267777') +
    line('M269 13V211M172 124H369','#995e3f',7) +
    path('M0 199H720V260H0Z','#c5844b') +
    line('M0 246H720M8 211H61M121 233H196M215 228H302','#9f5c3a',4) +
    at(140,193,1,
      outline('M-58-10H43V18H-58Q-72 4-58-10Z','#b84538',3) +
      path('M-51-5H44V12H-51Z',cream) +
      outline('M-46-34H55V-10H-46Q-60-22-46-34Z','#42746a',3) +
      path('M-40-29H56V-15H-40Z',cream)) +
    oval(579,231,96,10,'#a7643d') +
    star(388,91,1.1,sun) + star(378,78,.53,sun);
}

const backgrounds = {15: peaks, 16: lagoon, 17: skyPost, 18: mine, 19: archive};

const worlds = {
  15: {
    title: 'Тропа трёх вершин', name: 'Лемур Тико', accent: '#176348',
    intro: 'Туман скрыл дорогу к обсерватории. Тико ищет три сигнальных флага.',
    mission: 'Реши три задачи и отметь путь на карте.',
    stages: ['У водопада', 'На перевале', 'У телескопа'],
    finish: 'Все три флага на месте. Тропа к звёздам открыта!'
  },
  16: {
    title: 'Маяк в лагуне', name: 'Скат Луми', accent: '#235b9f',
    intro: 'У маяка погасли три кольца света. Луми ждёт корабли с дальних островов.',
    mission: 'Зажги три кольца, чтобы корабли нашли бухту.',
    stages: ['Коралловый риф', 'Синяя бухта', 'Фонарь маяка'],
    finish: 'Три кольца светятся. Корабли благополучно вошли в бухту!'
  },
  17: {
    title: 'Почта над облаками', name: 'Стриж Рэй', accent: '#174f60',
    intro: 'Из-за ветра письма перепутались. Рэю нужно облететь три воздушные станции.',
    mission: 'Реши задачи и доставь три письма.',
    stages: ['Взлётная полоса', 'Облачный мост', 'Башня ветров'],
    finish: 'Письма у адресатов. Рэй возвращается на базу!'
  },
  18: {
    title: 'Чертёж под землёй', name: 'Крот Метр', accent: '#164b7a',
    intro: 'На карте тоннелей не хватает трёх фрагментов. Метр уже спустился с линейкой.',
    mission: 'Восстанови карту по клеткам.',
    stages: ['Вход в шахту', 'Подземная река', 'Зал кристаллов'],
    finish: 'Карта готова. Теперь до кристаллов можно дойти без ошибок!'
  },
  19: {
    title: 'Архив верных идей', name: 'Сова Веста', accent: '#185a4f',
    intro: 'Кто-то подменил факты выдумками. Веста принесла три страницы на проверку.',
    mission: 'На каждой странице найди все верные утверждения.',
    stages: ['Старый каталог', 'Тайная полка', 'Книга открытий'],
    finish: 'Все три страницы проверены. Архив снова в порядке!'
  }
};

const friends = {15: lemur, 16: ray, 17: swift, 18: mole, 19: owl};
export function getQuestWorld(exam) {
  const id = Number(exam);
  if (!Object.hasOwn(worlds, id)) throw new RangeError('Ожидается номер задания от 15 до 19.');
  const friend = friends[id]();
  return {
    ...worlds[id], stages: worlds[id].stages.slice(),
    mascot: svg('180 180', friend),
    scene: svg('720 260', backgrounds[id]() + at(468, 16, 1.32, friend))
  };
}
