import { refreshProductSettings } from './product-registries.mjs';
import { refreshMemberSettings } from './member-registries.mjs';

// The settings of a tool with what its site's registries say now (the products' manufacturers, the members' levels), read again each time they are used.
export const refreshSettings = async settings => settings.collection === 'products' ? refreshProductSettings(settings) : settings.collection === 'members' ? refreshMemberSettings(settings) : settings;
