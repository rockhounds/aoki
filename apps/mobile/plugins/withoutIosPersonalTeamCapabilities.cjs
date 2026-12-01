const { withEntitlementsPlist, withInfoPlist } = require("expo/config-plugins");

module.exports = function withoutIosPersonalTeamCapabilities(config) {
  config = withEntitlementsPlist(config, (modConfig) => {
    delete modConfig.modResults["aps-environment"];
    delete modConfig.modResults["com.apple.developer.applesignin"];
    delete modConfig.modResults["com.apple.developer.associated-domains"];
    return modConfig;
  });
  return withInfoPlist(config, (modConfig) => {
    modConfig.modResults.ExpoWidgets_EnablePushNotifications = false;
    return modConfig;
  });
};
