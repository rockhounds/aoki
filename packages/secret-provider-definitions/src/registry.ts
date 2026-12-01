import { makeSecretProviderDefinitionRegistry } from "@aoki/secret-provider-core/shared/definition";
import * as OnePassword from "@aoki/secret-provider-onepassword/shared/definition";

export const builtInSecretProviderDefinitions = makeSecretProviderDefinitionRegistry([
  OnePassword.definition,
]);
