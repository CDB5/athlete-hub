import {existsSync} from 'node:fs';
const root=new URL('../',import.meta.url);
const source=existsSync(new URL('site/app.js',root))?new URL('site/',root):root;
export const appFile=path=>new URL(path,source);
