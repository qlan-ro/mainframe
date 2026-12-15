import '../styles/app.css';
import { prewarmBeforeMount } from './boot-local';

prewarmBeforeMount();
void import('./mount-app');
