// Лист-модуль общего состояния: main (открытие окон), draw (перехват рисования) и
// settings-menu смотрят сюда, не импортируя друг друга. Режим рисования форм активен,
// пока отрисована палитра шаблонов.
export const WT = { palette: null, settings: null };

export const isTemplateMode = () => WT.palette?.rendered === true;
