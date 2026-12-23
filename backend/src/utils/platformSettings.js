import PlatformSetting from '../models/PlatformSetting.js';

/** The super admin's settings. Fields never saved yet get their defaults from the model. */
export async function getSettings() {
  return (await PlatformSetting.findOne({ key: 'default' })) || new PlatformSetting({ key: 'default' });
}
