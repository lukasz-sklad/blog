// Jedno miejsce na daty świątecznych dekoracji - używają go ChristmasMood.js i EchoTerminal.js.
// Wszystko wyłącza się z początkiem 6 stycznia (ostatni dzień dekoracji to 5 stycznia).
const DECEMBER_START = {
  santa: 5, // Mikołaj; od tego dnia ikony terminala są u góry
  snow: 16,
  tree: 21,
};
const JANUARY_END = 6;

export const getChristmasDecorations = (date = new Date()) => {
  const month = date.getMonth(); // 0 = Styczeń, 11 = Grudzień
  const day = date.getDate();
  const isOn = (start) =>
    (month === 11 && day >= start) || (month === 0 && day < JANUARY_END);

  return {
    santa: isOn(DECEMBER_START.santa),
    snow: isOn(DECEMBER_START.snow),
    tree: isOn(DECEMBER_START.tree),
  };
};
