// Activities derived from the exact figures, expressions, and keys in oge-bank-v1.
// The activity stages scaffold those originals; they don't submit a bank result.
const m = String.raw;
export const algebra = {
  6: [
    {
      id: 'fraction-repair', mechanic: 'repair', sourceIds: ['OGE-6.8'],
      title: 'Почини деление',
      prompt: m`Проверь черновик вычисления $\frac{21}{2}:\frac35$, затем собери верные шаги. Остальные карточки отправь в «Не подходит».`,
      diagnosis:{
        options:[
          {id:'whole',label:m`$\frac{21}{2}=10{,}5$.`},
          {id:'product',label:m`$\frac{21}{2}:\frac35=\frac{21}{2}\cdot\frac35$.`},
          {id:'compare',label:m`Результат деления больше $\frac{21}{2}$.`}
        ],
        wrong:['product']
      },
      items: [
        {id:'same', math:m`\frac{21}{2}\cdot\frac35`},
        {id:'invert', math:m`\frac{21}{2}\cdot\frac53`},
        {id:'both', math:m`\frac{2}{21}\cdot\frac53`},
        {id:'answer', math:m`\frac{35}{2}=17{,}5`},
        {id:'wrong-answer', math:m`\frac{63}{10}=6{,}3`}
      ],
      targets: [{id:'rule', label:'Замени деление'},{id:'value',label:'Сократи и вычисли'},{id:'reject',label:'Не подходит'}],
      solutions: {same:'reject',invert:'rule',both:'reject',answer:'value','wrong-answer':'reject'},
      hint: 'При делении переворачивается только делитель. Первая дробь остаётся прежней.',
      explain: m`Делитель $\frac35$ заменяем обратным числом $\frac53$, а деление — умножением. Сокращаем $21:3=7$ и получаем $\frac{35}{2}=17{,}5$.`
    },
    {
      id: 'fraction-vault', mechanic: 'restore', sourceIds: ['OGE-6.10'],
      title: 'Вскрой дробь изнутри',
      prompt: m`Собери расчёт $\frac{1}{\frac1{30}+\frac1{42}}$ изнутри наружу: положи карточки в три пропуска.`,
      items: [
        {id:'inverse',math:m`1:\frac2{35}=\frac{35}{2}=17{,}5`},
        {id:'common',math:m`\frac7{210}+\frac5{210}`},
        {id:'sum',math:m`\frac{12}{210}=\frac2{35}`}
      ],
      targets: [{id:'common',label:'Дроби с общим знаменателем'},{id:'sum',label:'Сумма в знаменателе'},{id:'inverse',label:'Внешнее деление'}],
      solutions: {inverse:'inverse',common:'common',sum:'sum'},
      hint: 'Начни в нижней части большой дроби. Общий знаменатель для 30 и 42 — 210.',
      explain: m`В знаменателе $\frac1{30}+\frac1{42}=\frac{7+5}{210}=\frac2{35}$. Внешняя дробь теперь означает $1:\frac2{35}=17{,}5$.`
    }
  ],
  7: [
    {
      id: 'number-line-flags', mechanic: 'sort', sourceIds: ['OGE-7.7'],
      title: 'Расставь флажки',
      prompt: 'Точки A, B, C и D на числовой прямой идут слева направо. Положи на каждый флажок его число.',
      items: [
        {id:'c',math:m`-0{,}09`},{id:'a',math:m`-0{,}93`},
        {id:'d',math:m`0{,}03`},{id:'b',math:m`-0{,}39`}
      ],
      targets: [{id:'a',label:'A · слева'},{id:'b',label:'B'},{id:'c',label:'C'},{id:'d',label:'D · справа'}],
      solutions:{c:'c',a:'a',d:'d',b:'b'},
      hint: 'Слева располагаются меньшие числа. Среди отрицательных дальше от нуля то, у которого больше модуль.',
      explain: m`$-0{,}93 < -0{,}39 < -0{,}09 < 0{,}03$, значит $-0{,}09$ соответствует точка C. В исходной задаче это вариант 3.`
    },
    {
      id: 'root-customs', mechanic: 'sort', sourceIds: ['OGE-7.14','OGE-7.15'],
      title: 'Пропуск для корней',
      prompt: m`Пропускают только числа из отрезка $[5;6]$. Разложи корни по двум корзинам, не вычисляя их десятичные значения.`,
      items: [
        {id:'r23',math:m`\sqrt{23}`},{id:'r31',math:m`\sqrt{31}`},
        {id:'r6',math:m`\sqrt{6}`},{id:'r27',math:m`\sqrt{27}`},{id:'r5',math:m`\sqrt{5}`}
      ],
      targets: [{id:'allow',label:'Внутри, включая границы'},{id:'reject',label:'Вне отрезка'}],
      solutions:{r23:'reject',r31:'allow',r6:'reject',r27:'allow',r5:'reject'},
      hint: 'Возведи границы отрезка в квадрат и сравни их с числами под корнями.',
      explain: m`$5^2=25$, $6^2=36$. Только 27 и 31 принадлежат отрезку $[25;36]$. Поэтому в №7.14 подходит только $\sqrt{31}$, а в №7.15 $\sqrt{27}$ лежит строго между 5 и 6.`
    }
  ],
  8: [
    {
      id: 'power-workbench', mechanic: 'restore', sourceIds: ['OGE-8.3'],
      title: 'Собери степень',
      prompt: m`Разложи $\frac{1}{2^{-11}}\cdot\frac{1}{2^7}$ на детали: сначала восстанови оба множителя, затем собери произведение и вычисли.`,
      items: [
        {id:'product',math:m`2^{11-7}=2^4`},
        {id:'second',math:m`2^{-7}`},
        {id:'value',math:'16'},
        {id:'first',math:m`2^{11}`}
      ],
      targets: [{id:'first',label:'Левая дробь'},{id:'second',label:'Правая дробь'},{id:'product',label:'Одна степень'},{id:'value',label:'Числовой ответ'}],
      solutions:{product:'product',second:'second',value:'value',first:'first'},
      hint: 'При переходе к обратной степени меняется знак показателя. При умножении степеней одного основания показатели складываются.',
      explain: m`Левая дробь равна $2^{11}$, правая — $2^{-7}$. Тогда произведение равно $2^{11-7}=16$.`
    },
    {
      id: 'square-root-fix', mechanic: 'repair', sourceIds: ['OGE-8.34'],
      title: 'Ревизия корня',
      prompt: m`Проверь черновик для $\sqrt{a^2+4ab+4b^2}$ при $a=2$, $b=-4$. Затем собери вычисление и убери неверные карточки в «Не подходит».`,
      diagnosis:{
        options:[
          {id:'square',label:m`$a^2+4ab+4b^2=(a+2b)^2$.`},
          {id:'argument',label:m`При подстановке $a+2b=-6$.`},
          {id:'sign',label:m`$\sqrt{(a+2b)^2}=-6$.`},
          {id:'sign-check',label:m`Под корнем после подстановки стоит $36$.`}
        ],
        wrong:['sign']
      },
      items: [
        {id:'inside',math:m`(a+2b)^2`},
        {id:'wrong-root',math:m`a+2b`},
        {id:'answer',math:m`|2+2\cdot(-4)|=6`},
        {id:'wrong-inside',math:m`(a-2b)^2`},
        {id:'root',math:m`|a+2b|`}
      ],
      targets: [{id:'square',label:'Что под корнем'},{id:'root',label:'Что после извлечения'},{id:'answer',label:'Результат подстановки'},{id:'reject',label:'Не подходит'}],
      solutions:{inside:'square','wrong-root':'reject',answer:'answer','wrong-inside':'reject',root:'root'},
      hint: 'Арифметический квадратный корень не бывает отрицательным. Квадрат выражения под корнем не снимает вопрос о его знаке.',
      explain: m`$a^2+4ab+4b^2=(a+2b)^2$. Поэтому после извлечения корня получаем $|a+2b|$, а при подстановке — $|-6|=6$.`
    }
  ],
  9: [
    {
      id: 'recover-zero-root', mechanic: 'repair', sourceIds: ['OGE-9.10'],
      title: 'Проверка уравнения',
      prompt: m`Проверь записи решения $x^2=5x$. Затем собери правильные шаги и отправь лишние карточки в «Не подходит». Нужен меньший корень.`,
      diagnosis:{
        options:[
          {id:'collect',label:m`Переносим правую часть влево: $x^2-5x=0$.`},
          {id:'zero',label:m`$x=0$ не подходит: делить на ноль нельзя.`},
          {id:'check-five',label:m`При $x=5$ в обеих частях исходного уравнения получается $25$.`},
          {id:'equiv',label:m`Уравнения $x^2=5x$ и $x=5$ равносильны.`}
        ],
        wrong:['zero','equiv']
      },
      items: [
        {id:'product',math:m`x(x-5)=0`},
        {id:'division',label:'Разделить обе части на x'},
        {id:'two',math:m`x=0\text{ или }x=5`},
        {id:'min',math:'0'},
        {id:'bad-min',math:'5'}
      ],
      targets: [{id:'step',label:'Равносильное преобразование'},{id:'roots',label:'Все корни'},{id:'answer',label:'Меньший корень'},{id:'reject',label:'Не подходит'}],
      solutions:{product:'step',division:'reject',two:'roots',min:'answer','bad-min':'reject'},
      hint: 'Деление на x не учитывает случай x = 0. Что будет, если перенести всё влево?',
      explain: m`$x^2-5x=x(x-5)=0$. Нулём может быть любой множитель, поэтому корни $0$ и $5$. В бланк идёт меньший: $0$.`
    },
    {
      id: 'root-checkpoint', mechanic: 'sort', sourceIds: ['OGE-9.8','OGE-9.11'],
      title: 'Отбор корней',
      prompt: 'У обоих заданий нужно записать меньший корень. Распредели карточки: что действительно идёт в бланк, а что остаётся в решении?',
      items: [
        {id:'n3',label:'№9.8',math:'3'},
        {id:'p1',label:'№9.11',math:'1'},
        {id:'m3',label:'№9.8',math:'-3'},
        {id:'p5',label:'№9.11',math:'5'}
      ],
      targets: [{id:'allow',label:'В бланк'},{id:'reject',label:'Верный корень, но не для бланка'}],
      solutions:{n3:'reject',p1:'allow',m3:'allow',p5:'reject'},
      clue: m`№9.8: $x^2-9=0$. №9.11: $x^2-6x+5=0$.`,
      hint: 'У каждой пары сравни сами числа, а не их модули. Положительный и отрицательный корни не равны.',
      explain: m`Из $x^2=9$ получаем $-3$ и $3$, в бланк идёт $-3$. Из $(x-1)(x-5)=0$ получаем $1$ и $5$, в бланк идёт $1$.`
    }
  ],
  10: [
    {
      id: 'dice-baskets', mechanic: 'sort', sourceIds: ['OGE-10.10'],
      title: 'Две кости: разложи исходы',
      prompt: 'Первое число на карточке — первый бросок, второе — второй. Разложи исходы по суммам 3, 4 и 5. Остальное отправь в «Мимо».',
      items: [
        {id:'p13',math:'(1;3)'},{id:'p11',math:'(1;1)'},{id:'p23',math:'(2;3)'},
        {id:'p21',math:'(2;1)'},{id:'p14',math:'(1;4)'},{id:'p22',math:'(2;2)'},
        {id:'p12',math:'(1;2)'},{id:'p31',math:'(3;1)'},{id:'p41',math:'(4;1)'},
        {id:'p32',math:'(3;2)'},{id:'p26',math:'(2;6)'}
      ],
      targets: [{id:'sum3',label:'Сумма 3'},{id:'sum4',label:'Сумма 4'},{id:'sum5',label:'Сумма 5'},{id:'reject',label:'Мимо'}],
      solutions:{p13:'sum4',p11:'reject',p23:'sum5',p21:'sum3',p14:'sum5',p22:'sum4',p12:'sum3',p31:'sum4',p41:'sum5',p32:'sum5',p26:'reject'},
      hint: m`Пары $(1;2)$ и $(2;1)$ — разные исходы с одной и той же суммой.`,
      explain: m`Подходит 2 пары с суммой 3, 3 с суммой 4 и 4 с суммой 5. Всего у двух бросков $6\cdot 6=36$ равновозможных исходов, поэтому $P=\frac{2+3+4}{36}=0{,}25$.`
    },
    {
      id: 'without-replacement', mechanic: 'repair', sourceIds: ['OGE-10.9'],
      title: 'Один уже вытащили',
      prompt: 'В ящике 7 жёлтых и 14 зелёных карандашей. Первый вынутый карандаш зелёный, его не вернули. Проверь записи и собери вероятность того, что второй тоже будет зелёным.',
      diagnosis:{
        options:[
          {id:'before',label:'До первого выбора в ящике был 21 карандаш.'},
          {id:'total',label:'Для второго выбора всего 21 возможный исход.'},
          {id:'green',label:'Для второго выбора подходят все 14 исходных зелёных карандашей.'},
          {id:'yellow',label:'После первого выбора осталось 7 жёлтых карандашей.'}
        ],
        wrong:['total','green']
      },
      items: [
        {id:'before-green',math:'14'},{id:'after-total',math:'20'},
        {id:'before-total',math:'21'},{id:'after-green',math:'13'}
      ],
      targets: [{id:'num',label:'Числитель · осталось зелёных'},{id:'den',label:'Знаменатель · осталось всего'},{id:'reject',label:'Не подходит'}],
      solutions:{'before-green':'reject','after-total':'den','before-total':'reject','after-green':'num'},
      hint: 'Первый зелёный карандаш уже не в ящике. Убавь его и среди зелёных, и в общем количестве.',
      explain: m`Осталось $14-1=13$ зелёных и $7+14-1=20$ карандашей всего. Вероятность снова взять зелёный: $\frac{13}{20}=0{,}65$.`
    }
  ],
  12: [
    {
      id: 'formula-workshop', mechanic: 'sort', sourceIds: ['OGE-12.7','OGE-12.9','OGE-12.10'],
      title: 'Мастерская формул',
      prompt: 'Три прибора ждут формулу для неизвестной. Подбери каждому карточку и отправь ошибочные перестановки в брак.',
      clue: m`Даны $P=mgh$, $P=I^2R$ и $a=\omega^2R$. В двух задачах $R$ обозначает разные величины.`,
      items: [
        {id:'resistor',math:m`R=\frac{P}{I^2}`},
        {id:'no-square',math:m`R=\frac{a}{\omega}`},
        {id:'mass',math:m`m=\frac{P}{gh}`},
        {id:'radius',math:m`R=\frac{a}{\omega^2}`},
        {id:'wrong-mass',math:m`m=\frac{Pg}{h}`}
      ],
      targets: [{id:'mass',label:'Масса · кг'},{id:'resistor',label:'Сопротивление · Ом'},{id:'radius',label:'Радиус · м'},{id:'reject',label:'Брак'}],
      solutions:{resistor:'resistor','no-square':'reject',mass:'mass',radius:'radius','wrong-mass':'reject'},
      hint: 'Чтобы оставить искомый множитель, дели на все остальные множители, не забывая показатели степени.',
      explain: m`Из $P=mgh$ делением на $gh$ выделяем $m$ (в банке 20 кг). Из $P=I^2R$ и $a=\omega^2R$ выделяем $R$ делением на $I^2$ и $\omega^2$: в банке 3 Ом и 6 м.`
    },
    {
      id: 'speed-relay', mechanic: 'relay', sourceIds: ['OGE-12.6'],
      title: 'Эстафета: от энергии к скорости',
      prompt: m`Дано $m=1200$ кг, энергия 240 тысяч Дж и $E=\frac{mv^2}{2}$. Выбери карточку для каждого этапа, от перевода единиц до ответа.`,
      items: [
        {id:'positive',label:'м/с',math:m`v=20`},
        {id:'units',label:'Дж',math:m`E=240000`},
        {id:'isolate',math:m`v^2=\frac{2E}{m}`},
        {id:'calculate',math:m`v^2=\frac{480000}{1200}=400`}
      ],
      targets: [{id:'units',label:'1 · Перевод единиц'},{id:'isolate',label:'2 · Вырази квадрат скорости'},{id:'calculate',label:'3 · Вычисли квадрат'},{id:'positive',label:'4 · Запиши скорость'}],
      solutions:{positive:'positive',units:'units',isolate:'isolate',calculate:'calculate'},
      hint: '240 тысяч — не 240. После вычисления квадрата скорости ещё нужен корень.',
      explain: m`Сначала $E=240000$ Дж. Тогда $v^2=2E/m=400$. Скорость неотрицательна, поэтому $v=20$ м/с.`
    }
  ],
  14: [
    {
      id: 'growth-sort', mechanic: 'sort', sourceIds: ['OGE-14.1','OGE-14.4','OGE-14.9','OGE-14.10'],
      title: 'Шаг или множитель?',
      prompt: 'Отправь каждый процесс к его механизму. Смотри именно на то, что меняется между соседними шагами, а не на то, растёт величина или убывает.',
      items: [
        {id:'decay',label:'Масса изотопа вдвое меньше каждые 6 минут'},
        {id:'seats',label:'В каждом следующем ряду на 3 места больше'},
        {id:'colony',label:'Масса колонии втрое больше каждые 20 минут'},
        {id:'temperature',label:'Температура снижается на 9 °C каждую минуту'}
      ],
      targets: [{id:'diff',label:'Постоянная разность'},{id:'ratio',label:'Постоянный множитель'}],
      solutions:{decay:'ratio',seats:'diff',colony:'ratio',temperature:'diff'},
      hint: '«На 3 больше» и «в 3 раза больше» означают разные операции.',
      explain: m`Для рядов и температуры шаги постоянны: $+3$ и $-9$. Для изотопа и колонии постоянны множители $\frac12$ и $3$: это геометрические, а не арифметические прогрессии.`
    },
    {
      id: 'braking-timeline', mechanic: 'relay', sourceIds: ['OGE-14.6'],
      title: 'Тормозной след',
      prompt: 'В первую секунду машина проехала 20 м. В каждую следующую — на 4 м меньше. Восстанови путь по секундам до первого нуля.',
      items: [
        {id:'m8',label:'8 м'},{id:'m0',label:'0 м'},{id:'m20',label:'20 м'},
        {id:'m12',label:'12 м'},{id:'m4',label:'4 м'},{id:'m16',label:'16 м'}
      ],
      targets: Array.from({length:6}, (_, i) => ({id:'s'+(i+1),label:(i+1)+'-я секунда'})),
      solutions:{m8:'s4',m0:'s6',m20:'s1',m12:'s3',m4:'s5',m16:'s2'},
      hint: 'С каждой секундой вычитай 4 м из пути за предыдущую секунду. Ноль означает, что новых метров нет.',
      explain: m`$20+16+12+8+4=60$ м. Нулевой член пути не добавляет. Это сумма пяти положительных членов арифметической прогрессии.`
    }
  ]
};
