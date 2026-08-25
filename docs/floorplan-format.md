# Формат схемы зала

`schemaVersion: 1`

Холст редактора хранится одним JSON-ом в `FloorPlan.draft`, а его снимки —
в `FloorPlanVersion.data`. Столы и зоны при публикации дублируются в обычные
таблицы: **в JSON лежит вид, в таблицах — смысл**. Бронь ссылается на
`Table.id`, а не на объект холста, поэтому перерисовка схемы её не ломает.

## Холст

```jsonc
{
  "schemaVersion": 1,
  "width": 345,          // система координат зала, не пиксели экрана
  "height": 486,
  "grid": 5,             // шаг сетки редактора, на геометрию не влияет
  "background": null,    // подложка-обрисовка: { url, x, y, width, height, opacity }
  "objects": [ /* ... */ ]
}
```

Координаты всегда в системе зала. Zoom и pan живут только в редакторе:
после масштабирования числа в JSON не меняются.

Подложка хранится ссылкой на файл. `base64` внутри JSON запрещён — одна
фотография плана превратит каждое автосохранение в мегабайты трафика.

## Объект

```jsonc
{
  "id": "table-7",       // стабильный между сохранениями
  "kind": "table",
  "x": 74, "y": 104,     // ЦЕНТР объекта
  "width": 120, "height": 70,
  "rotation": 0,         // градусы по часовой
  "z": 3,
  "groupId": "g1",       // объекты одной группы двигаются вместе
  "locked": false,
  "hidden": false,
  "points": [[0,0],[0,300]]   // ломаная у стен, контур у зон
}
```

Типы: `table`, `zone`, `wall`, `door`, `window`, `stairs`, `column`,
`entrance`, `exit`, `emergency-exit`, `bar`, `stage`, `dancefloor`, `toilet`,
`wardrobe`, `cashier`, `kitchen`, `sofa`, `decor`, `plant`, `text`, `image`.

Архитектура (`wall`…`emergency-exit`) не бронируется и живёт на своём слое.

## Стол

```jsonc
"table": {
  "tableId": "cmt8...",   // пусто у стола, который ещё не публиковали
  "number": 7,
  "shape": "RECT",        // ROUND | SQUARE | RECT | BOOTH
  "publicName": "VIP-1",  // что видит гость; пусто — показываем number
  "internalName": "у колонны",
  "minGuests": 4, "maxGuests": 6, "extraSeats": 2,
  "feature": "у сцены",
  "features": ["stage", "socket", "wheelchair"],
  "deposit": null, "minOrder": null, "serviceFee": null,
  "durationMinutes": null, "minLeadMinutes": null, "maxHorizonDays": null,
  "onlineBookable": true, "instantConfirm": false, "priority": 1,
  "description": "Столик у панорамного окна",
  "internalNote": "шатается, подложить",   // наружу не отдаётся никогда
  "zoneObjectId": "zone-2",
  "seatLayout": { "count": 6, "gap": 14, "sides": ["top", "bottom"] }
}
```

`null` в денежных полях и во времени означает «взять с уровня выше»:
зона → заведение. Ноль означает ноль.

### Места

Либо правило `seatLayout`, либо явный список `seats`. Список приоритетнее.

```jsonc
"seats": [
  { "index": 1, "x": -40, "y": -49, "rotation": 180, "kind": "CHAIR",
    "isChildSeat": false, "isWheelchair": false, "isBookable": true }
]
```

Координаты мест **относительно центра стола**: стол поворачивается — стулья
едут с ним, пересчитывать нечего.

Автораскладка (`layoutSeats`): круглый стол — равномерно по окружности;
прямоугольный — по сторонам пропорционально их длине, поэтому за столом
120×70 шестеро садятся по трое вдоль, а не по краям.

## Зона

```jsonc
"zone": {
  "zoneId": "cmt8...",
  "kind": "TERRACE",      // BAR | STAGE | TERRACE | ENTRANCE | WINDOWS
  "label": "Терраса",
  "color": "#C08243",
  "capacity": 24,
  "onlineBookable": true,
  "deposit": null, "serviceFee": null, "minGuests": null,
  "sortOrder": 1
}
```

Контур зоны рисуется подложкой и не должен перехватывать клик по столу.

## Версии формата

`migrateCanvas()` поднимает старый JSON до текущей версии. Файл с
`schemaVersion` больше нашей отклоняется: читать вслепую то, что сохранил
более новый редактор, — верный способ потерять данные.

## Что происходит при публикации

1. `validateCanvas()` — ошибки блокируют, предупреждения нет.
2. Неизменяемый снимок в `FloorPlanVersion`.
3. Зоны → таблица `Zone` (ссылки `zoneObjectId` превращаются в настоящие id).
4. Столы → `Table`, места → `TableSeat`.
5. Столы, пропавшие из схемы, уходят в архив (`archivedAt`), а не удаляются.
6. В черновик записываются проставленные `tableId` / `zoneId`.

Всё это — одна транзакция. Стол с будущей бронью публикацию останавливает:
сначала заведение разбирается с гостем.
