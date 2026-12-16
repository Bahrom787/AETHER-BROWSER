/** Preload for the privileged browser interface window. */
import { UI_CHANNELS, UI_EVENTS } from '@shared/ipc';
import { exposeBridge } from './bridge';

exposeBridge('aether', UI_CHANNELS, UI_EVENTS);
