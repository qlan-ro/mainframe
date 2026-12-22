export const isHtmlPath = (path: string) => /\.html?$/i.test(path);

export const fileName = (path: string) => path.split('/').pop() || path;
