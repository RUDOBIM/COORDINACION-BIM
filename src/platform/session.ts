// Nombre del usuario activo, usado por paneles heredados (comentarios) sin pasar props.
let currentUserName = '';
export const setCurrentUserName = (n: string) => { currentUserName = n; };
export const getCurrentUserName = () => currentUserName;
