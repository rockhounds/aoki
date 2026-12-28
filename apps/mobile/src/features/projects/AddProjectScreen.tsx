import { errorDisplayMessage, type MarkedText } from "@aoki/client-runtime/errors";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import * as Dialog from "../../components/ui/Dialog";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { NavigationRow } from "../../components/ui/NavigationRow";
import { SettingsScreen } from "../settings/components/SettingsScreen";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { Button } from "../../components/ui/Button";
import {
  addProjectRemoteSourceLabel,
  addProjectRemoteSourcePathHint,
  addProjectRemoteSourceProvider,
  buildAddProjectRemoteSourceReadiness,
  buildProjectCreateCommand,
  canCreateProjectInEnvironment,
  findExistingAddProject,
  getAddProjectInitialQuery,
  getCloneDestinationBrowsePath,
  getCloneDestinationPath,
  getCloneDirectoryLeafName,
  findNamedProjectFolder,
  getProjectLocationCloneDestination,
  parseAddProjectCloneUrl,
  resolveProjectLocations,
  type NewProjectPublishTarget,
  type ProjectLocation,
  getCloneDirectoryName,
  getDefaultCloneUrl,
  getNewProjectPublishTarget,
  getNewProjectPublishTargets,
  getNewProjectRepository,
  githubIncompleteOwnerRepositoryMessage,
  isMissingCloneParentBrowseFailure,
  defaultHostCloneUrl,
  normalizePastedCloneUrl,
  parseAddProjectRemoteSource,
  resolveAddProjectEnvironment,
  resolveAddProjectPath,
  sortAddProjectProviderSources,
  type OfferedSourceControlProviders,
  type AddProjectRemoteSource,
} from "@aoki/client-runtime/operations/projects";
import {
  connectionStatusText,
  type EnvironmentConnectionPhase,
} from "@aoki/client-runtime/connection";
import {
  canPreloadBrowsePath,
  createBrowseNavigationCoordinator,
  filterFilesystemBrowseEntries,
  getFilesystemBrowsePath,
  resolveFilesystemReadAccess,
} from "@aoki/client-runtime/state/filesystem";
import {
  appendBrowsePathSegment,
  hasTrailingPathSeparator,
  inferProjectTitleFromPath,
  isExplicitRelativeProjectPath,
  isWindowsPlatform,
} from "@aoki/client-runtime/state/projects";
import { newProjectFolderName, resolvePastedPath } from "@aoki/shared/path";
import {
  AuthOrchestrationOperateScope,
  AuthSettingsWriteScope,
  AuthSourceControlWriteScope,
  AuthFilesystemReadScope,
} from "@aoki/contracts/auth";
import {
  CommandId,
  ProjectId,
  type EnvironmentId,
  type TurnItemId,
} from "@aoki/contracts/baseSchemas";
import type { EnvironmentMachineKind, ScopedThreadRef } from "@aoki/contracts/environment";
import { resolveEnvironmentMachineKind, type ServerConfig } from "@aoki/contracts/server";
import type { ProjectCreateNewInput } from "@aoki/contracts/project";
import { SourceControlProviderKind } from "@aoki/contracts/sourceControl";
import {
  StackActions,
  useNavigation,
  useRoute,
  type NavigationState,
  type ParamListBase,
} from "@react-navigation/native";
import { SymbolView } from "../../components/ui/AppSymbol";
import { type M, msg, T, useGT, useMessages, Var } from "gt-react-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Arr from "effect/Array";
import * as Cause from "effect/Cause";
import * as Order from "effect/Order";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { cn } from "../../lib/cn";
import { useProjects, useServerConfigs, waitForProject } from "../../state/entities";
import { filesystemEnvironment } from "../../state/filesystem";
import { waitForHandoffClone } from "../../state/projectClones";
import { threadHandoffEnvironment } from "../../state/threadHandoff";
import { threadHasQueuedMessages } from "../../state/use-thread-outbox";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { projectEnvironment } from "../../state/projects";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentQuery } from "../../state/query";
import { environmentSession, useEnvironmentScope, readEnvironmentScope } from "../../state/session";
import { useEnvironmentConnection } from "../../state/presentation";
import { sourceControlEnvironment } from "../../state/sourceControl";
import { AppText as Text, AppTextInput as TextInput } from "../../components/ui/AppText";
import { EnvironmentMachineSymbol } from "../../components/EnvironmentMachineSymbol";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { SourceControlIcon } from "./SourceControlIcon";
import {
  sourceControlClients,
  sourceControlProviderName,
} from "@aoki/client-runtime/source-control-clients";
import { ThemedSwitch } from "../../components/ui/ThemedSwitch";
import { uuidv4 } from "../../lib/uuid";
import { useAtomCommand } from "../../state/use-atom-command";
import { suggestAppAccessForRemote } from "./suggestAppAccess";
import { useAtomQueryRunner } from "../../state/use-atom-query-runner";
import {
  useRemoteConnectionStatus,
  useRemoteEnvironmentRuntime,
  useSavedRemoteConnections,
} from "../../state/use-remote-environment-registry";
import { chooserDraftKey } from "./AddProjectScreen.logic";
import { readNewTaskFlowState } from "../threads/new-task-flow-state";
import {
  createNewTaskDraft,
  retargetSavedNewTaskDraft,
  setComposerDraftText,
  updateComposerDraftSettings,
  waitForComposerDraftsLoaded,
} from "../../state/use-composer-drafts";

interface EnvironmentOption {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly platform: string;
  readonly machine: EnvironmentMachineKind;
  readonly serverConfig: ServerConfig | null;
  readonly locations: ReadonlyArray<ProjectLocation>;
  readonly connectionState: EnvironmentConnectionPhase;
  readonly connectionError: string | null;
  readonly i18nConnectionError?: MarkedText;
  readonly connectionErrorTraceId: string | null;
  readonly offeredSourceControlProviders: OfferedSourceControlProviders | undefined;
  readonly isPinned: boolean;
}

const environmentBaseOrder = Order.mapInput(
  Order.Struct({
    label: Order.String,
    environmentId: Order.String,
  }),
  (environment: EnvironmentOption) => ({
    label: environment.label,
    environmentId: String(environment.environmentId),
  }),
);

const environmentOptionOrder = Order.mapInput(
  Order.Struct({
    pinnedRank: Order.Number,
    label: Order.String,
    environmentId: Order.String,
  }),
  (environment: EnvironmentOption) => ({
    pinnedRank: environment.isPinned ? 0 : 1,
    label: environment.label,
    environmentId: String(environment.environmentId),
  }),
);

function platformFromOs(os: string | null | undefined): string {
  if (os === "windows") return "Win32";
  if (os === "darwin") return "MacIntel";
  if (os === "linux") return "Linux";
  return "";
}

function errorMessage(error: unknown, m: M): string {
  return error instanceof Error && errorDisplayMessage(error, m) !== null
    ? (errorDisplayMessage(error, m) ?? error.message)
    : m(msg("An error occurred."));
}

function stringParam(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function sourceFromParam(value: string | string[] | undefined): AddProjectRemoteSource {
  return parseAddProjectRemoteSource(stringParam(value));
}

function SectionTitle(props: { readonly children: string }) {
  return (
    <Text
      className={
        Platform.OS === "android"
          ? "px-4 text-sm font-aoki-medium text-primary-text"
          : "px-1 text-2xs font-aoki-bold tracking-[0.7px] uppercase text-foreground-muted"
      }
    >
      {props.children}
    </Text>
  );
}

function AddProjectShell(props: { readonly children: ReactNode; readonly title: string }) {
  const insets = useSafeAreaInsets();

  return (
    // A collapsible wrapper lets formSheet resizing mistake the full-height view for a header and collapse the ScrollView.
    <SettingsScreen title={props.title}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{
          paddingHorizontal: Platform.OS === "android" ? 16 : 20,
          paddingTop: 16,
          paddingBottom: Math.max(insets.bottom, 18) + 18,
          gap: Platform.OS === "android" ? 16 : 10,
        }}
      >
        {props.children}
      </ScrollView>
    </SettingsScreen>
  );
}

function ListSection(props: { readonly children: ReactNode }) {
  return (
    <View
      className={
        Platform.OS === "android"
          ? "overflow-hidden rounded-[28px] bg-grouped-card"
          : "overflow-hidden rounded-[24px] bg-grouped-card"
      }
    >
      {props.children}
    </View>
  );
}

function EnvironmentOptionRow(
  props: Omit<Parameters<typeof ListRow>[0], "subtitle"> & {
    readonly environment: EnvironmentOption;
  },
) {
  const { environment, ...row } = props;
  const messages = useMessages();
  return (
    <ListRow
      {...row}
      subtitle={
        canCreateProjectInEnvironment(environment.connectionState)
          ? undefined
          : connectionStatusText(
              {
                phase: environment.connectionState,
                error: environment.connectionError,
                ...(environment.i18nConnectionError === undefined
                  ? {}
                  : { i18nError: environment.i18nConnectionError }),
                traceId: environment.connectionErrorTraceId,
              },
              messages,
            )
      }
    />
  );
}

function ListRow(props: {
  readonly title: ReactNode;
  readonly subtitle?: string | null;
  readonly icon: ReactNode;
  readonly disabled?: boolean;
  readonly selected?: boolean;
  readonly isFirst?: boolean;
  readonly right?: ReactNode;
  readonly onPress?: () => void;
}) {
  if (Platform.OS === "android") {
    return (
      <NavigationRow
        className="bg-grouped-card"
        title={props.title}
        subtitle={props.subtitle}
        leading={props.icon}
        trailing={props.right}
        disabled={props.disabled}
        onPress={props.onPress}
        accessibilityRole={props.selected !== undefined ? "radio" : "button"}
        accessibilityState={props.selected !== undefined ? { checked: props.selected } : undefined}
      />
    );
  }
  return (
    <Pressable
      disabled={props.disabled}
      onPress={props.onPress}
      className={cn(
        "bg-grouped-card px-3.5 py-2.5 active:opacity-70",
        !props.isFirst && "border-t border-border-subtle",
        props.disabled && "opacity-[0.45]",
      )}
    >
      <View className="flex-row items-center gap-3">
        <View
          className={
            props.selected
              ? "h-7 w-7 items-center justify-center rounded-full bg-primary"
              : "h-7 w-7 items-center justify-center"
          }
        >
          {props.icon}
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="text-base leading-snug font-aoki-bold">{props.title}</Text>
          {props.subtitle ? (
            <Text className="text-sm leading-snug text-foreground-muted" numberOfLines={2}>
              {props.subtitle}
            </Text>
          ) : null}
        </View>
        {"right" in props ? (
          props.right
        ) : !props.disabled ? (
          <SymbolView
            name="chevron.right"
            size={13}
            tintColorClassName="accent-chevron"
            type="monochrome"
          />
        ) : null}
      </View>
    </Pressable>
  );
}

function PrimaryActionButton(props: {
  readonly label: string;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly onPress: () => void;
}) {
  return <Button {...props} tone="primary" fullWidth />;
}

function ProjectPathInput(props: {
  readonly value: string;
  readonly disabled?: boolean;
  readonly onChangeText: (value: string) => void;
  readonly onSubmit: () => void;
}) {
  const gt = useGT();
  return (
    <TextInput
      accessibilityLabel={gt`Folder path`}
      className="rounded-[24px] px-4 py-0 text-base leading-snug"
      value={props.value}
      editable={!props.disabled}
      onChangeText={(text) => props.onChangeText(resolvePastedPath(props.value, text))}
      autoCapitalize="none"
      autoCorrect={false}
      placeholder="~/projects/my-app"
      returnKeyType="done"
      onSubmitEditing={props.onSubmit}
    />
  );
}

function useResolveHomePath(environment: EnvironmentOption | null) {
  const environmentRuntime = useRemoteEnvironmentRuntime(environment?.environmentId ?? null);
  const loadBrowsePath = useAtomQueryRunner(filesystemEnvironment.browse, {
    reportFailure: false,
    reportDefect: false,
  });
  // Registered roots are absolute and `~` expands on the host, so ask the host for its home.
  return async (path: string): Promise<string> => {
    if (
      !/^~(?:[\\/]|$)/.test(path) ||
      !environment ||
      !readEnvironmentScope(environment.environmentId, AuthFilesystemReadScope) ||
      !canPreloadBrowsePath(environmentRuntime?.connectionState)
    ) {
      return path;
    }
    const home = await loadBrowsePath({
      environmentId: environment.environmentId,
      input: { partialPath: "~" },
    });
    return AsyncResult.isSuccess(home) && home.value
      ? `${home.value.parentPath.replace(/[\\/]+$/, "")}${path.slice(1)}`
      : path;
  };
}

function useBrowsePathInput(
  environment: EnvironmentOption | null,
  pinnedDirectoryName = "",
  cloneDestination?: string,
) {
  const environmentId = environment?.environmentId ?? null;
  const clonePathCaseSensitive = !isWindowsPlatform(environment?.platform ?? "");
  const initialDirectory =
    cloneDestination ??
    getAddProjectInitialQuery(environment?.serverConfig?.settings.addProjectBaseDirectory);
  const seedPath = isExplicitRelativeProjectPath(initialDirectory) ? "~/" : initialDirectory;
  // Each host keeps the path last typed or browsed for it, and shows its own default until then,
  // so switching hosts and back loses nothing. With no host selected (one dropping out briefly),
  // the field keeps the last path typed anywhere.
  const [paths, setPaths] = useState<{
    readonly byHost: ReadonlyMap<EnvironmentId, string>;
    readonly last: string;
  }>(() => ({ byHost: new Map(), last: seedPath }));
  const pathInput =
    environmentId === null ? paths.last : (paths.byHost.get(environmentId) ?? seedPath);
  const commitPathInput = (path: string) =>
    setPaths((current) => {
      const byHost = new Map(current.byHost);
      if (environmentId !== null) {
        byHost.set(environmentId, path);
      }
      return { byHost, last: path };
    });
  const environmentRuntime = useRemoteEnvironmentRuntime(environmentId);
  const loadBrowsePath = useAtomQueryRunner(filesystemEnvironment.browse, {
    reportFailure: false,
    reportDefect: false,
  });
  const [browseNavigation] = useState(createBrowseNavigationCoordinator);
  const [navigatingEnvironmentId, setNavigatingEnvironmentId] = useState<
    EnvironmentId | null | undefined
  >(undefined);
  const isBrowseNavigating = navigatingEnvironmentId === environmentId;
  const setPathInput = (path: string) => {
    browseNavigation.invalidate();
    setNavigatingEnvironmentId(undefined);
    commitPathInput(path);
  };
  const navigateToBrowsePath = async (input: {
    readonly browseDirectoryPath: string;
    readonly selectedDirectoryName?: string;
  }) => {
    const selectedDirectoryPath = input.selectedDirectoryName
      ? appendBrowsePathSegment(input.browseDirectoryPath, input.selectedDirectoryName)
      : input.browseDirectoryPath;
    const nextPathInput =
      pinnedDirectoryName && input.selectedDirectoryName
        ? getCloneDestinationBrowsePath({
            browseDirectoryPath: input.browseDirectoryPath,
            selectedDirectoryName: input.selectedDirectoryName,
            cloneDirectoryName: pinnedDirectoryName,
            caseSensitive: clonePathCaseSensitive,
          })
        : getCloneDestinationPath(selectedDirectoryPath, pinnedDirectoryName);
    setNavigatingEnvironmentId(environmentId);
    const committed = await browseNavigation.run(
      async () => {
        if (
          environment &&
          readEnvironmentScope(environment.environmentId, AuthFilesystemReadScope) &&
          canPreloadBrowsePath(environmentRuntime?.connectionState)
        ) {
          await loadBrowsePath({
            environmentId: environment.environmentId,
            input: { partialPath: selectedDirectoryPath },
          });
        }
      },
      () => commitPathInput(nextPathInput),
    );
    if (committed) {
      setNavigatingEnvironmentId(undefined);
    }
    return committed;
  };

  // oxlint-disable-next-line aoki/no-unreasoned-state-sync -- invalidates the browse navigation coordinator on unmount so in-flight browses do not commit
  useEffect(
    () => () => {
      browseNavigation.invalidate();
    },
    [browseNavigation],
  );

  const resolveHomePath = useResolveHomePath(environment);

  return { isBrowseNavigating, pathInput, setPathInput, navigateToBrowsePath, resolveHomePath };
}

function useEnvironmentOptions(
  selectedEnvironmentId: EnvironmentId | null = null,
): ReadonlyArray<EnvironmentOption> {
  const serverConfigByEnvironmentId = useServerConfigs();
  const { savedConnectionsById } = useSavedRemoteConnections();
  const { connectedEnvironments } = useRemoteConnectionStatus();

  return ((): ReadonlyArray<EnvironmentOption> => {
    const runtimeByEnvironmentId = new Map(
      connectedEnvironments.map((environment) => [environment.environmentId, environment] as const),
    );
    const options = Object.values(savedConnectionsById).map((connection) => {
      const config = serverConfigByEnvironmentId.get(connection.environmentId);
      const runtime = runtimeByEnvironmentId.get(connection.environmentId);
      return {
        environmentId: connection.environmentId,
        label: connection.environmentLabel,
        platform: platformFromOs(config?.environment.platform.os ?? null),
        machine: resolveEnvironmentMachineKind(config ?? null),
        serverConfig: config ?? null,
        locations: resolveProjectLocations(config),
        connectionState: runtime?.connectionState ?? "available",
        connectionError: runtime?.connectionError ?? null,
        ...(runtime?.i18nConnectionError === undefined
          ? {}
          : { i18nConnectionError: runtime.i18nConnectionError }),
        connectionErrorTraceId: runtime?.connectionErrorTraceId ?? null,
        offeredSourceControlProviders: config?.settings.offeredSourceControlProviders,
        isPinned: runtime?.isPinned ?? false,
      };
    });
    return Arr.sort(
      options.filter(
        (environment) =>
          canCreateProjectInEnvironment(environment.connectionState) ||
          environment.environmentId === selectedEnvironmentId,
      ),
      environmentOptionOrder,
    );
  })();
}

function useSelectedEnvironment(requestedEnvironmentId: EnvironmentId | null): {
  readonly environmentOptions: ReadonlyArray<EnvironmentOption>;
  readonly selectedEnvironment: EnvironmentOption | null;
  readonly setSelectedEnvironmentId: (environmentId: EnvironmentId) => void;
} {
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState(requestedEnvironmentId);
  const [previousRequest, setPreviousRequest] = useState(requestedEnvironmentId);
  if (previousRequest !== requestedEnvironmentId) {
    setPreviousRequest(requestedEnvironmentId);
    setSelectedEnvironmentId(requestedEnvironmentId);
  }
  const environmentOptions = useEnvironmentOptions(selectedEnvironmentId);
  const selectedEnvironment =
    environmentOptions.find((environment) => environment.environmentId === selectedEnvironmentId) ??
    Arr.sort(
      environmentOptions.filter((environment) =>
        canCreateProjectInEnvironment(environment.connectionState),
      ),
      environmentBaseOrder,
    )[0] ??
    null;

  return {
    environmentOptions,
    selectedEnvironment,
    setSelectedEnvironmentId,
  };
}

function EmptyEnvironmentState() {
  const navigation = useNavigation();
  const gt = useGT();

  return (
    <View className="items-center gap-3 rounded-2xl bg-grouped-card px-5 py-8">
      <Text className="text-center text-lg font-aoki-bold">{gt`Environment unavailable`}</Text>
      <Text className="text-center text-sm leading-normal text-foreground-muted">
        {gt`Start or reconnect an environment before adding a project.`}
      </Text>
      <View className="mt-1">
        <Button
          label={gt`Add environment`}
          tone="primary"
          onPress={() => navigation.dispatch(StackActions.replace("ConnectionsNew"))}
        />
      </View>
    </View>
  );
}

function SourceControlRow(props: {
  readonly source: SourceControlProviderKind;
  readonly selectedEnvironmentId: EnvironmentId;
  readonly ready: boolean;
  readonly hint: string;
  readonly isFirst: boolean;
}) {
  const navigation = useNavigation();
  const gt = useGT();
  const messages = useMessages();
  const title = gt`${{ provider: addProjectRemoteSourceLabel(props.source, messages) }} repository`;
  const subtitle = gt`Clone ${{ provider: addProjectRemoteSourceLabel(props.source, messages) }} ${{ hint: props.hint }}`;
  const icon = (
    <SourceControlIcon
      icon={sourceControlClients.get(props.source).icon}
      size={Platform.OS === "android" ? 24 : 18}
      colorClassName="accent-icon"
    />
  );

  if (!props.ready) {
    return (
      <ListRow title={title} subtitle={props.hint} icon={icon} disabled isFirst={props.isFirst} />
    );
  }

  return (
    <ListRow
      title={title}
      subtitle={subtitle}
      icon={icon}
      isFirst={props.isFirst}
      onPress={() =>
        navigation.dispatch(
          StackActions.push("AddProjectRepository", {
            environmentId: props.selectedEnvironmentId,
            source: props.source,
          }),
        )
      }
    />
  );
}

function RowSymbol(props: { readonly name: "folder" | "folder.badge.plus" | "checkmark" }) {
  return (
    <SymbolView
      name={props.name}
      size={
        props.name === "checkmark"
          ? Platform.OS === "android"
            ? 20
            : 14
          : Platform.OS === "android"
            ? 24
            : 17
      }
      tintColorClassName="accent-icon"
      type="monochrome"
    />
  );
}

function ProjectLocationRow(props: {
  readonly action: "create" | "clone" | "import";
  readonly name: string;
  readonly location: string;
  readonly disabled: boolean;
  readonly isFirst: boolean;
  readonly onPress: () => void;
}) {
  const { name, location } = props;
  return (
    <ListRow
      title={
        props.action === "create" ? (
          <T>
            Create <Var>{name}</Var>{" "}
            <Text className="font-sans text-foreground-muted">
              in <Var>{location}</Var>
            </Text>
          </T>
        ) : props.action === "clone" ? (
          <T>
            Clone <Var>{name}</Var>{" "}
            <Text className="font-sans text-foreground-muted">
              in <Var>{location}</Var>
            </Text>
          </T>
        ) : (
          <T>
            Import <Var>{name}</Var>{" "}
            <Text className="font-sans text-foreground-muted">
              from <Var>{location}</Var>
            </Text>
          </T>
        )
      }
      icon={<RowSymbol name={props.action === "import" ? "folder" : "folder.badge.plus"} />}
      disabled={props.disabled}
      isFirst={props.isFirst}
      onPress={props.onPress}
    />
  );
}

function OptionRow(props: {
  readonly title: string;
  readonly subtitle?: string;
  readonly icon: ReactNode;
  readonly value: boolean;
  readonly disabled: boolean;
  readonly isFirst: boolean;
  readonly onValueChange: (value: boolean) => void;
}) {
  return (
    <ListRow
      title={props.title}
      subtitle={props.subtitle}
      icon={props.icon}
      disabled={props.disabled}
      isFirst={props.isFirst}
      right={
        <ThemedSwitch
          accessibilityLabel={props.title}
          value={props.value}
          onValueChange={props.onValueChange}
        />
      }
      onPress={() => props.onValueChange(!props.value)}
    />
  );
}

interface AddProjectRow {
  readonly key: string;
  readonly action: "create" | "clone" | "import";
  readonly name: string;
  readonly location: string;
  readonly disabled: boolean;
  readonly target:
    | { readonly type: "folder"; readonly path: string }
    | { readonly type: "create"; readonly location: ProjectLocation }
    | { readonly type: "clone"; readonly location: ProjectLocation; readonly url: string };
}

/** Keeps the location last chosen for a new project or clone first in the list. */
function useRememberProjectLocation(environment: EnvironmentOption | null) {
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    reportFailure: false,
  });
  return (location: ProjectLocation) => {
    const config = environment?.serverConfig;
    if (
      !environment ||
      config?.environment.capabilities.projectCreateLocation !== true ||
      config.settings.lastProjectLocation === location.kind ||
      !readEnvironmentScope(environment.environmentId, AuthSettingsWriteScope)
    ) {
      return;
    }
    void updateSettings({
      environmentId: environment.environmentId,
      input: { patch: { lastProjectLocation: location.kind } },
    });
  };
}

function useFolderListing(environment: EnvironmentOption | null, directory: string | null) {
  const environmentId = environment?.environmentId ?? null;
  const canReadFiles = useEnvironmentScope(environmentId, AuthFilesystemReadScope);
  return useEnvironmentQuery(
    environmentId === null || directory === null || directory === "" || !canReadFiles
      ? null
      : filesystemEnvironment.browse({ environmentId, input: { partialPath: directory } }),
  );
}

export function AddProjectSourceScreen(props: { readonly environmentId?: string | string[] }) {
  const navigation = useNavigation();
  const { environmentOptions, selectedEnvironment, setSelectedEnvironmentId } =
    useSelectedEnvironment(stringParam(props.environmentId) as EnvironmentId | null);
  const canWriteSourceControl = useEnvironmentScope(
    selectedEnvironment?.environmentId ?? null,
    AuthSourceControlWriteScope,
  );
  const canCreateProject = useEnvironmentScope(
    selectedEnvironment?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const isConnected = canCreateProjectInEnvironment(selectedEnvironment?.connectionState);
  const canAddProject = isConnected && canCreateProject;
  const canCloneProject = canAddProject && canWriteSourceControl;
  const discoveryState = useEnvironmentQuery(
    selectedEnvironment === null || !isConnected
      ? null
      : sourceControlEnvironment.discovery({
          environmentId: selectedEnvironment.environmentId,
          input: {},
        }),
  );
  const messages = useMessages();
  const readiness = buildAddProjectRemoteSourceReadiness(discoveryState.data, messages);
  const gt = useGT();
  const projects = useProjects();
  const createNamedProject = useCreateNamedProject(selectedEnvironment);
  const cloneProject = useCloneProject(selectedEnvironment);
  const createProject = useCreateProject(selectedEnvironment);
  const resolveHomePath = useResolveHomePath(selectedEnvironment);
  const rememberLocation = useRememberProjectLocation(selectedEnvironment);
  const [input, setInput] = useState("");
  const [usesGit, setUsesGit] = useState(false);
  const [publishes, setPublishes] = useState(false);
  const [publishKind, setPublishKind] = useState<SourceControlProviderKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // State lags a render behind, so a double tap could start a second project.
  const submittingRef = useRef(false);

  const query = input.trim();
  const config = selectedEnvironment?.serverConfig ?? null;
  const locations = selectedEnvironment?.locations ?? [];
  const customLocation = locations.find(({ kind }) => kind === "custom");
  const supportsLocation = config?.environment.capabilities.projectCreateLocation === true;
  const browsePath = getFilesystemBrowsePath(query, selectedEnvironment?.platform ?? "");
  const isPath = query.length > 0 && browsePath.isBrowsing;
  const remoteUrl = isPath
    ? null
    : parseAddProjectCloneUrl(query, {
        discovery: discoveryState.data,
        settings: config?.settings,
        projects,
      });
  const incompleteOwnerMessage = githubIncompleteOwnerRepositoryMessage(
    SourceControlProviderKind.make("github"),
    query,
    messages,
  );
  const listing = useFolderListing(
    isConnected ? selectedEnvironment : null,
    isPath ? browsePath.directoryPath : (customLocation?.directory ?? null),
  );
  const publishTargets = getNewProjectPublishTargets(
    discoveryState.data,
    selectedEnvironment?.offeredSourceControlProviders,
  );
  const publishTarget = getNewProjectPublishTarget(publishTargets, publishKind);
  const folderName = newProjectFolderName(query);

  const submit = async (run: () => Promise<string | null>) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setError(null);
    setIsSubmitting(true);
    const failure = await run();
    submittingRef.current = false;
    setIsSubmitting(false);
    setError(failure);
  };
  const addFolder = (rawPath: string) =>
    submit(async () => {
      if (!selectedEnvironment) return null;
      const originRoute = getActiveRoute(navigation);
      const resolved = resolveAddProjectPath(
        { rawPath, currentProjectCwd: null, platform: selectedEnvironment.platform },
        messages,
      );
      if (!resolved.ok) return resolved.error;
      const result = await createProject(
        resolved.path,
        originRoute,
        await resolveHomePath(resolved.path),
      );
      return result && AsyncResult.isFailure(result)
        ? errorMessage(Cause.squash(result.cause), messages)
        : null;
    });
  const createIn = (location: ProjectLocation) =>
    submit(() => {
      const publishTo = publishes ? publishTarget : null;
      return createNamedProject(
        {
          name: query,
          ...(location.kind === "custom" ? { parentDirectory: location.directory } : {}),
          initializeGit: usesGit || publishTo !== null,
        },
        publishTo,
        () => rememberLocation(location),
      );
    });
  const cloneIn = (location: ProjectLocation, url: string) =>
    submit(() =>
      cloneProject({
        remoteUrl: url,
        destination: getProjectLocationCloneDestination(location, config, url),
        onStarted: () => rememberLocation(location),
      }),
    );

  const nameRows = (): ReadonlyArray<AddProjectRow> => {
    const existing = findNamedProjectFolder(listing.data?.entries ?? [], query);
    return locations.flatMap((location): AddProjectRow[] =>
      location.kind === "custom" && existing
        ? [
            {
              key: "import",
              action: "import",
              name: existing.name,
              location: location.label,
              disabled: false,
              target: { type: "folder", path: existing.fullPath },
            },
          ]
        : config?.newProjectsRoot === undefined || (location.kind === "custom" && !supportsLocation)
          ? []
          : [
              {
                key: location.kind,
                action: "create",
                name: folderName,
                location: location.label,
                // Until the listing arrives, this folder may turn out to exist.
                disabled:
                  location.kind === "custom" && listing.data === null && listing.isPending === true,
                target: { type: "create", location },
              },
            ],
    );
  };
  const pathRow = (): AddProjectRow => {
    const trimmed = query.replace(/[\\/]+$/, "");
    const name = inferProjectTitleFromPath(trimmed);
    const parent = trimmed.slice(0, trimmed.length - name.length);
    const exists = hasTrailingPathSeparator(query)
      ? listing.data !== null
      : filterFilesystemBrowseEntries(listing.data?.entries ?? [], browsePath.filterQuery)
          .exactEntry !== null;
    return {
      key: "path",
      action: exists ? "import" : "create",
      name: name || query,
      location: parent || query,
      disabled: listing.isPending === true && listing.data === null,
      target: { type: "folder", path: query },
    };
  };
  const runRow = (target: AddProjectRow["target"]) => {
    if (target.type === "folder") void addFolder(target.path);
    else if (target.type === "create") void createIn(target.location);
    else void cloneIn(target.location, target.url);
  };
  const rows: ReadonlyArray<AddProjectRow> =
    query.length === 0 || incompleteOwnerMessage !== null
      ? []
      : isPath
        ? [pathRow()]
        : remoteUrl !== null
          ? locations.map((location) => ({
              key: location.kind,
              action: "clone",
              name: getCloneDirectoryName(remoteUrl),
              location: location.label,
              disabled: !canCloneProject,
              target: { type: "clone", location, url: remoteUrl },
            }))
          : nameRows();
  const firstRow = rows[0];
  const createsNamedProject =
    !isPath && remoteUrl === null && rows.some(({ action }) => action === "create");
  const showEnvironments =
    environmentOptions.length > 1 || (selectedEnvironment !== null && !isConnected);

  return (
    <AddProjectShell title={gt`Add project`}>
      {selectedEnvironment === null ? <EmptyEnvironmentState /> : null}
      {error ? <ErrorBanner message={error} /> : null}

      {selectedEnvironment ? (
        <>
          <TextInput
            className="h-12 min-h-12 rounded-[24px] px-4 py-0 text-base leading-snug"
            value={input}
            onChangeText={(text) => setInput(resolvePastedPath(input, text))}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={gt`Project name, path, or Git URL`}
            returnKeyType="done"
            onSubmitEditing={() => {
              if (firstRow && canAddProject && !firstRow.disabled) runRow(firstRow.target);
            }}
          />
          {incompleteOwnerMessage !== null ? (
            <Text className="px-1 text-sm text-foreground-muted">{incompleteOwnerMessage}</Text>
          ) : null}
          {isConnected && !canCreateProject ? (
            <Text className="px-1 text-sm text-foreground-muted">
              {gt`This connection cannot add projects.`}
            </Text>
          ) : remoteUrl !== null && isConnected && !canCloneProject ? (
            <Text className="px-1 text-sm text-foreground-muted">
              {gt`This connection cannot clone projects.`}
            </Text>
          ) : null}
          {rows.length > 0 ? (
            <ListSection>
              {rows.map(({ key, target, ...row }, index) => (
                <ProjectLocationRow
                  key={key}
                  {...row}
                  disabled={row.disabled || !canAddProject || isSubmitting}
                  isFirst={index === 0}
                  onPress={() => runRow(target)}
                />
              ))}
              {remoteUrl !== null ? (
                <ListRow
                  title={gt`Choose another folder…`}
                  icon={<RowSymbol name="folder" />}
                  disabled={!canCloneProject || isSubmitting}
                  onPress={() =>
                    navigation.dispatch(
                      StackActions.push("AddProjectDestination", {
                        environmentId: selectedEnvironment.environmentId,
                        source: "url",
                        remoteUrl,
                        repositoryTitle: remoteUrl,
                        repositoryName: getCloneDirectoryName(remoteUrl),
                      }),
                    )
                  }
                />
              ) : null}
            </ListSection>
          ) : null}
          {isSubmitting ? <AppActivityIndicator colorClassName="accent-icon-muted" /> : null}
          {createsNamedProject && (supportsLocation || publishTarget !== null) ? (
            <ListSection>
              {supportsLocation ? (
                <OptionRow
                  title={gt`Create a Git repository`}
                  icon={
                    <SymbolView
                      name="arrow.triangle.branch"
                      size={Platform.OS === "android" ? 24 : 17}
                      tintColorClassName="accent-icon"
                      type="monochrome"
                    />
                  }
                  value={usesGit || publishes}
                  disabled={isSubmitting}
                  isFirst
                  onValueChange={(value) => {
                    setUsesGit(value);
                    if (!value) setPublishes(false);
                  }}
                />
              ) : null}
              {publishTarget !== null ? (
                <OptionRow
                  title={gt`Create private repository on ${{ provider: sourceControlProviderName(publishTarget.definition.kind) }}`}
                  subtitle={getNewProjectRepository(publishTarget, folderName)}
                  icon={
                    <SourceControlIcon
                      icon={publishTarget.definition.icon}
                      size={Platform.OS === "android" ? 24 : 18}
                      colorClassName="accent-icon"
                    />
                  }
                  value={publishes}
                  disabled={isSubmitting}
                  isFirst={!supportsLocation}
                  onValueChange={setPublishes}
                />
              ) : null}
              {publishes && publishTarget !== null && publishTargets.length > 1
                ? publishTargets.map((target) => {
                    const selected = target.definition.kind === publishTarget.definition.kind;
                    return (
                      <ListRow
                        key={target.definition.kind}
                        title={sourceControlProviderName(target.definition.kind)}
                        icon={
                          <SourceControlIcon
                            icon={target.definition.icon}
                            size={Platform.OS === "android" ? 24 : 17}
                            colorClassName="accent-icon"
                          />
                        }
                        selected={selected}
                        disabled={isSubmitting}
                        right={selected ? <RowSymbol name="checkmark" /> : null}
                        onPress={() => setPublishKind(target.definition.kind)}
                      />
                    );
                  })
                : null}
            </ListSection>
          ) : null}
          {isPath && isConnected ? (
            <FolderBrowser
              environment={selectedEnvironment}
              pathInput={query}
              setPathInput={setInput}
              navigateToBrowsePath={async ({ browseDirectoryPath, selectedDirectoryName }) => {
                setInput(
                  selectedDirectoryName
                    ? appendBrowsePathSegment(browseDirectoryPath, selectedDirectoryName)
                    : browseDirectoryPath,
                );
                return true;
              }}
            />
          ) : null}
          {query.length === 0 ? (
            <ListSection>
              <ListRow
                title={gt`Browse folders`}
                subtitle={gt`Browse a folder on disk`}
                icon={<RowSymbol name="folder.badge.plus" />}
                isFirst
                disabled={!canAddProject}
                onPress={() =>
                  navigation.dispatch(
                    StackActions.push("AddProjectLocal", {
                      environmentId: selectedEnvironment.environmentId,
                    }),
                  )
                }
              />
              {sortAddProjectProviderSources(
                readiness,
                selectedEnvironment.offeredSourceControlProviders,
              ).map((candidate) => (
                <SourceControlRow
                  key={candidate}
                  source={candidate}
                  selectedEnvironmentId={selectedEnvironment.environmentId}
                  ready={canCloneProject && readiness(candidate).ready}
                  hint={
                    !canCloneProject
                      ? gt`This connection cannot clone projects.`
                      : readiness(candidate).ready
                        ? addProjectRemoteSourcePathHint(candidate, messages)
                        : (readiness(candidate).hint ?? "")
                  }
                  isFirst={false}
                />
              ))}
            </ListSection>
          ) : null}
          {query.length === 0 && discoveryState.isPending ? (
            <AppActivityIndicator colorClassName="accent-icon-muted" />
          ) : null}
        </>
      ) : null}

      {showEnvironments ? (
        <>
          <SectionTitle>{gt`Environments`}</SectionTitle>
          <ListSection>
            {environmentOptions.map((environment, index) => (
              <EnvironmentOptionRow
                key={environment.environmentId}
                environment={environment}
                title={environment.label}
                icon={
                  <EnvironmentMachineSymbol
                    kind={environment.machine}
                    size={Platform.OS === "android" ? 24 : 17}
                    tintColorClassName="accent-icon"
                  />
                }
                selected={environment.environmentId === selectedEnvironment?.environmentId}
                disabled={
                  isSubmitting || !canCreateProjectInEnvironment(environment.connectionState)
                }
                isFirst={index === 0}
                right={
                  environment.environmentId === selectedEnvironment?.environmentId ? (
                    <RowSymbol name="checkmark" />
                  ) : null
                }
                onPress={() => setSelectedEnvironmentId(environment.environmentId)}
              />
            ))}
          </ListSection>
        </>
      ) : null}
    </AddProjectShell>
  );
}

function getActiveRoute(navigation: {
  getState: () => NavigationState<ParamListBase> | undefined;
}) {
  const state = navigation.getState();
  return state?.routes[state.index];
}

function isActiveRoute(
  navigation: Parameters<typeof getActiveRoute>[0],
  originRoute: ReturnType<typeof getActiveRoute>,
): boolean {
  const activeRoute = getActiveRoute(navigation);
  // A warm link can change the task without replacing its native route key.
  return (
    originRoute !== undefined &&
    activeRoute?.key === originRoute.key &&
    activeRoute.name === originRoute.name &&
    activeRoute.params === originRoute.params
  );
}

function useOpenNewTaskDraft() {
  const navigation = useNavigation<NativeStackNavigationProp<ReactNavigation.RootParamList>>();
  const selectDetail = useSelectWorkspaceDetail();
  return async (
    params: {
      environmentId: EnvironmentId;
      projectId: ProjectId;
      title: string;
      cloning?: "1";
      draftId?: string;
    },
    originRoute: NavigationState<ParamListBase>["routes"][number] | undefined,
    workspaceMode?: "local",
  ) => {
    if (!isActiveRoute(navigation, originRoute)) return;
    const chooserDraft =
      params.draftId === undefined
        ? chooserDraftKey(
            navigation.getState()?.routes ?? [],
            (flowKey) => readNewTaskFlowState(flowKey).draftKey,
          )
        : null;
    const carried =
      chooserDraft !== null &&
      (await retargetSavedNewTaskDraft(chooserDraft, {
        environmentId: params.environmentId,
        projectId: params.projectId,
      }).catch(() => false));
    if (!isActiveRoute(navigation, originRoute)) return;
    const draftId = carried
      ? chooserDraft
      : (params.draftId ?? (workspaceMode === undefined ? null : createNewTaskDraft(params)));
    if (draftId !== null && workspaceMode !== undefined) {
      updateComposerDraftSettings(draftId, {
        workspaceSelection: {
          mode: workspaceMode,
          branch: null,
          worktreePath: null,
          followsCurrentCheckout: true,
        },
      });
    }
    selectDetail({
      name: "Thread",
      params: { draft: draftId === null ? params : { ...params, draftId } },
    });
  };
}

async function draftWithPrompt(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  prompt: string,
): Promise<string> {
  await waitForComposerDraftsLoaded();
  const draftId = createNewTaskDraft({ environmentId, projectId });
  setComposerDraftText(draftId, prompt);
  return draftId;
}

function useOpenExistingProject(environment: EnvironmentOption | null) {
  const m = useMessages();
  const openNewTaskDraft = useOpenNewTaskDraft();
  const updateProject = useAtomCommand(projectEnvironment.update, {
    label: "project unarchive",
  });
  const projects = useProjects();

  return async (
    path: string,
    originRoute: ReturnType<typeof getActiveRoute>,
    clone?: { readonly remoteUrl: string; readonly prompt: string | null },
  ): Promise<boolean> => {
    if (!environment) return false;
    const existing = findExistingAddProject({
      projects,
      environmentId: environment.environmentId,
      path,
    });
    if (!existing) return false;
    // A folder holding another repository is not this clone; let the clone report it occupied.
    if (
      clone &&
      existing.repositoryIdentity?.canonicalKey !==
        sourceControlClients.repositoryKeyFromRemote(clone.remoteUrl)
    ) {
      return false;
    }
    const prompt = clone?.prompt;
    // Adding an archived project's folder again brings the project back.
    const unarchived =
      existing.archivedAt == null ||
      (
        await updateProject({
          environmentId: existing.environmentId,
          input: { projectId: existing.id, archived: false },
        })
      )._tag === "Success";
    Dialog.alert(
      m(msg("Project already exists")),
      unarchived
        ? existing.title
        : m(msg`${{ title: existing.title }} is still archived. Try again later.`),
    );
    void openNewTaskDraft(
      {
        environmentId: existing.environmentId,
        projectId: existing.id,
        title: existing.title,
        ...(prompt
          ? await draftWithPrompt(existing.environmentId, existing.id, prompt).then(
              (draftId) => ({ draftId }),
              () => ({}),
            )
          : {}),
      },
      originRoute,
    );
    return true;
  };
}

function useCreateProject(environment: EnvironmentOption | null) {
  const m = useMessages();
  const openNewTaskDraft = useOpenNewTaskDraft();
  const navigation = useNavigation();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const openExistingProject = useOpenExistingProject(environment);

  return async (
    workspaceRoot: string,
    originRoute = getActiveRoute(navigation),
    lookupPath = workspaceRoot,
  ) => {
    if (
      !environment ||
      !canCreateProjectInEnvironment(environment.connectionState) ||
      !readEnvironmentScope(environment.environmentId, AuthOrchestrationOperateScope)
    ) {
      Dialog.alert(
        m(msg("Project not added")),
        m(
          msg`This connection cannot add projects right now. Any existing files remain at ${{ path: workspaceRoot }}.`,
        ),
      );
      return;
    }

    if (await openExistingProject(lookupPath, originRoute)) {
      return;
    }

    const projectId = ProjectId.make(uuidv4());
    const command = buildProjectCreateCommand({
      commandId: CommandId.make(uuidv4()),
      projectId,
      workspaceRoot,
    });
    const result = await createProject({
      environmentId: environment.environmentId,
      input: command,
    });
    if (AsyncResult.isFailure(result)) {
      return result;
    }
    // A successful command can precede its project in the client store. The
    // draft treats a missing project as a reason to return to the chooser.
    const project = await waitForProject(
      { environmentId: environment.environmentId, projectId },
      15_000,
    );
    if (project === null) {
      Dialog.alert(
        m(msg("Project added")),
        m(
          msg(
            "The project was created but has not reached this device yet. It will appear in the project list once the connection catches up.",
          ),
        ),
      );
      return result;
    }
    void openNewTaskDraft(
      {
        environmentId: environment.environmentId,
        projectId,
        title: inferProjectTitleFromPath(workspaceRoot),
      },
      originRoute,
    );
    return result;
  };
}

const PROJECT_NOT_SYNCED = msg(
  "The project was created but has not reached this device yet. It will appear in the project list once the connection catches up.",
);

/** Creates a project from a name and opens its first draft. Resolves to the failure to show. */
function useCreateNamedProject(environment: EnvironmentOption | null) {
  const m = useMessages();
  const navigation = useNavigation();
  const openNewTaskDraft = useOpenNewTaskDraft();
  const createNew = useAtomCommand(projectEnvironment.createNew, { reportFailure: false });
  const checkPublishedAppAccess = useAtomCommand(sourceControlEnvironment.checkAppAccess, {
    reportFailure: false,
    reportDefect: false,
  });
  const publishRepository = useAtomCommand(sourceControlEnvironment.publishRepository, {
    reportFailure: false,
  });

  return async (
    input: ProjectCreateNewInput,
    publishTo: NewProjectPublishTarget | null,
    onCreated: () => void,
  ): Promise<string | null> => {
    if (!environment) return null;
    const { environmentId } = environment;
    const originRoute = getActiveRoute(navigation);
    const result = await createNew({ environmentId, input });
    if (AsyncResult.isFailure(result)) return errorMessage(Cause.squash(result.cause), m);
    onCreated();
    const { projectId, workspaceRoot, commitError } = result.value;
    if (commitError !== undefined) {
      Dialog.alert(m(msg("Created without a first commit")), commitError);
    }
    if (publishTo !== null) {
      void publishRepository({
        environmentId,
        input: {
          cwd: workspaceRoot,
          provider: publishTo.definition.kind,
          repository: getNewProjectRepository(publishTo, workspaceRoot),
          visibility: "private",
        },
      }).then((publishResult) => {
        if (AsyncResult.isFailure(publishResult)) {
          Dialog.alert(
            m(
              msg`Could not create the ${{ provider: sourceControlProviderName(publishTo.definition.kind) }} repository`,
            ),
            errorMessage(Cause.squash(publishResult.cause), m),
          );
        } else {
          void suggestAppAccessForRemote(
            checkPublishedAppAccess,
            environmentId,
            publishResult.value.remoteUrl,
          );
        }
      });
    }
    // The draft screen resolves its project from the client store, so it
    // must not open before the create event has arrived.
    const project = await waitForProject({ environmentId, projectId }, 15_000);
    if (project === null) return m(PROJECT_NOT_SYNCED);
    void openNewTaskDraft(
      { environmentId, projectId, title: input.name },
      originRoute,
      // Worktrees are for work beside existing code; a new repository has none yet.
      input.initializeGit === true ? "local" : undefined,
    );
    return null;
  };
}

/** Clones into a new project and opens its first draft. Resolves to the failure to show. */
function useCloneProject(environment: EnvironmentOption | null) {
  const m = useMessages();
  const navigation = useNavigation();
  const openNewTaskDraft = useOpenNewTaskDraft();
  const openExistingProject = useOpenExistingProject(environment);
  const resolveHomePath = useResolveHomePath(environment);
  const startProjectClone = useAtomCommand(sourceControlEnvironment.startProjectClone, {
    reportFailure: false,
  });
  const checkAppAccess = useAtomCommand(sourceControlEnvironment.checkAppAccess, {
    reportFailure: false,
    reportDefect: false,
  });

  return async (input: {
    readonly remoteUrl: string;
    readonly destination: string;
    readonly prompt?: string | null;
    readonly subdirectory?: string | undefined;
    readonly onStarted?: () => void;
  }): Promise<string | null> => {
    if (
      !environment ||
      !readEnvironmentScope(environment.environmentId, AuthSourceControlWriteScope) ||
      !readEnvironmentScope(environment.environmentId, AuthOrchestrationOperateScope)
    ) {
      return null;
    }
    const { environmentId } = environment;
    const { remoteUrl, prompt } = input;
    const resolved = resolveAddProjectPath(
      { rawPath: input.destination, currentProjectCwd: null, platform: environment.platform },
      m,
    );
    if (!resolved.ok) return resolved.error;
    const originRoute = getActiveRoute(navigation);
    if (
      await openExistingProject(await resolveHomePath(resolved.path), originRoute, {
        remoteUrl,
        prompt: prompt ?? null,
      })
    ) {
      return null;
    }
    const title = inferProjectTitleFromPath(resolved.path);
    const startResult = await startProjectClone({
      environmentId,
      input: {
        projectId: ProjectId.make(uuidv4()),
        title,
        createdAt: new Date().toISOString(),
        remoteUrl,
        destinationPath: resolved.path,
        ...(input.subdirectory ? { subdirectory: input.subdirectory } : {}),
      },
    });
    if (AsyncResult.isFailure(startResult)) {
      return errorMessage(Cause.squash(startResult.cause), m);
    }
    input.onStarted?.();
    void suggestAppAccessForRemote(checkAppAccess, environmentId, remoteUrl);
    const { projectId } = startResult.value;
    // Wait for the create event; the client store otherwise falls back to the project picker and loses clone controls.
    const project = await waitForProject({ environmentId, projectId }, 15_000);
    if (project === null) return m(PROJECT_NOT_SYNCED);
    void openNewTaskDraft(
      {
        environmentId,
        projectId,
        title,
        cloning: "1",
        ...(prompt
          ? await draftWithPrompt(environmentId, projectId, prompt).then(
              (draftId) => ({ draftId }),
              () => ({}),
            )
          : {}),
      },
      originRoute,
    );
    return null;
  };
}

function useEnvironmentFromParam(
  environmentIdParam: string | string[] | undefined,
): EnvironmentOption | null {
  const environmentOptions = useEnvironmentOptions();
  const environmentId = stringParam(environmentIdParam) as EnvironmentId | null;
  return resolveAddProjectEnvironment(environmentOptions, environmentId);
}

export function AddProjectRepositoryScreen(props: {
  readonly environmentId?: string | string[];
  readonly source?: string | string[];
}) {
  const lookupRepositoryQuery = useAtomQueryRunner(sourceControlEnvironment.repository, {
    reportFailure: false,
  });
  const navigation = useNavigation();
  const originRoute = useRoute();
  const environment = useEnvironmentFromParam(props.environmentId);
  const source = sourceFromParam(props.source);
  const projects = useProjects();
  const serverConfigs = useServerConfigs();
  const discoveryState = useEnvironmentQuery(
    environment === null || source !== "url"
      ? null
      : sourceControlEnvironment.discovery({
          environmentId: environment.environmentId,
          input: {},
        }),
  );
  const [repositoryInput, setRepositoryInput] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingLookup = useRef<AbortController | null>(null);
  const gt = useGT();
  const messages = useMessages();

  // oxlint-disable-next-line aoki/no-unreasoned-state-sync -- cancels the repository lookup when its screen unmounts
  useEffect(() => () => pendingLookup.current?.abort(), []);

  const changeRepositoryInput = (nextInput: string) => {
    setRepositoryInput(nextInput);
    if (nextInput === repositoryInput) return;
    pendingLookup.current?.abort();
    pendingLookup.current = null;
    setIsSubmitting(false);
  };

  const lookupRepository = async () => {
    const m = messages;
    if (!environment || repositoryInput.trim().length === 0 || pendingLookup.current) return;
    if (!isActiveRoute(navigation, originRoute)) return;
    const incompleteOwnerMessage = githubIncompleteOwnerRepositoryMessage(
      source,
      repositoryInput,
      messages,
    );
    if (incompleteOwnerMessage) {
      setError(incompleteOwnerMessage);
      return;
    }
    setError(null);
    setIsSubmitting(true);
    const provider = addProjectRemoteSourceProvider(source);
    if (!provider) {
      const remoteUrl = normalizePastedCloneUrl(repositoryInput, {
        discovery: discoveryState.data,
        settings: serverConfigs.get(environment.environmentId)?.settings,
        projects,
      });
      navigation.dispatch(
        StackActions.push("AddProjectDestination", {
          environmentId: environment.environmentId,
          source,
          remoteUrl,
          repositoryTitle: remoteUrl,
          repositoryName: getCloneDirectoryName(remoteUrl),
        }),
      );
      setIsSubmitting(false);
      return;
    }

    const lookup = new AbortController();
    pendingLookup.current = lookup;
    const result = await lookupRepositoryQuery(
      {
        environmentId: environment.environmentId,
        input: {
          provider,
          repository: repositoryInput.trim(),
        },
      },
      { signal: lookup.signal },
    );
    if (lookup.signal.aborted) return;
    pendingLookup.current = null;
    setIsSubmitting(false);
    if (!isActiveRoute(navigation, originRoute)) return;
    if (AsyncResult.isFailure(result)) {
      setError(errorMessage(Cause.squash(result.cause), m));
    } else {
      const repository = result.value;
      navigation.dispatch(
        StackActions.push("AddProjectDestination", {
          environmentId: environment.environmentId,
          source,
          remoteUrl: getDefaultCloneUrl(repository),
          repositoryTitle: repository.nameWithOwner,
          repositoryName: getCloneDirectoryName(repository.nameWithOwner),
        }),
      );
    }
  };

  return (
    <AddProjectShell
      title={source === "url" ? gt`Git URL` : addProjectRemoteSourceLabel(source, messages)}
    >
      {error ? <ErrorBanner message={error} /> : null}
      {environment ? (
        <>
          <TextInput
            className="h-12 min-h-12 rounded-[24px] px-4 py-0 text-base leading-snug"
            value={repositoryInput}
            onChangeText={changeRepositoryInput}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={
              source === "url"
                ? (defaultHostCloneUrl("org/repo") ?? "https://example.com/org/repo.git")
                : addProjectRemoteSourcePathHint(source, messages)
            }
            returnKeyType="next"
            onSubmitEditing={() => void lookupRepository()}
          />
          <PrimaryActionButton
            label={source === "url" ? gt`Continue` : gt`Lookup repository`}
            disabled={isSubmitting || repositoryInput.trim().length === 0}
            onPress={() => void lookupRepository()}
            loading={isSubmitting}
          />
        </>
      ) : (
        <EmptyEnvironmentState />
      )}
    </AddProjectShell>
  );
}

function FolderBrowser(props: {
  readonly environment: EnvironmentOption;
  readonly pathInput: string;
  readonly setPathInput: (path: string) => void;
  readonly navigateToBrowsePath: (input: {
    readonly browseDirectoryPath: string;
    readonly selectedDirectoryName?: string;
  }) => Promise<boolean>;
  readonly pinnedDirectoryName?: string;
  readonly cloning?: boolean;
  readonly disabled?: boolean;
}) {
  const messages = useMessages();
  const browsePath = getFilesystemBrowsePath(props.pathInput, props.environment.platform);
  const browseInput =
    browsePath.directoryPath.length > 0 ? { partialPath: browsePath.directoryPath } : null;
  const fileAccessSession = useEnvironmentQuery(
    environmentSession.sessionStateAtom(props.environment.environmentId),
  );
  const fileEnvironment = useEnvironmentConnection(props.environment.environmentId);
  const fileAccess = resolveFilesystemReadAccess(
    {
      isCatalogReady: fileEnvironment.isReady,
      connection: fileEnvironment.connection,
      session: fileAccessSession.data,
      sessionError: fileAccessSession.error,
    },
    messages,
  );
  const { canReadFiles } = fileAccess;
  const browseState = useEnvironmentQuery(
    !canReadFiles || browseInput === null
      ? null
      : filesystemEnvironment.browse({
          environmentId: props.environment.environmentId,
          input: browseInput,
        }),
  );
  const pinnedDirectoryName = props.pinnedDirectoryName ?? "";
  const pinnedDirectoryMatches = isWindowsPlatform(props.environment.platform)
    ? browsePath.filterQuery.toLowerCase() === pinnedDirectoryName.toLowerCase()
    : browsePath.filterQuery === pinnedDirectoryName;
  const browseFilterQuery = pinnedDirectoryMatches ? "" : browsePath.filterQuery;
  const { visibleEntries: visibleBrowseEntries } = filterFilesystemBrowseEntries(
    browseState.data?.entries ?? [],
    browseFilterQuery,
  );
  const gt = useGT();

  return (
    <>
      <SectionTitle>{gt`Browse folders`}</SectionTitle>
      {!canReadFiles && !fileAccess.isPending ? (
        <ErrorBanner
          message={fileAccess.error ?? gt`This connection cannot browse host folders.`}
        />
      ) : null}
      {browseState.error === null ? null : isMissingCloneParentBrowseFailure({
          cloning: props.cloning === true,
          failure: browseState.failure,
        }) ? (
        <Text className="text-sm text-foreground-muted">
          {gt`This folder does not exist yet. Cloning creates it.`}
        </Text>
      ) : (
        <ErrorBanner message={browseState.error} />
      )}
      <ListSection>
        {fileAccess.isPending || (browseState.isPending && browseState.data === null) ? (
          <View className="items-center py-5">
            <AppActivityIndicator colorClassName="accent-icon-muted" />
          </View>
        ) : null}
        {browsePath.canBrowseUp ? (
          <ListRow
            title=".."
            icon={
              <SymbolView
                name="arrow.turn.left.up"
                size={Platform.OS === "android" ? 24 : 17}
                tintColorClassName="accent-icon-muted"
                type="monochrome"
              />
            }
            isFirst
            disabled={props.disabled}
            right={null}
            onPress={() => {
              if (browsePath.parentPath) {
                void props.navigateToBrowsePath({
                  browseDirectoryPath: browsePath.parentPath,
                });
              }
            }}
          />
        ) : null}
        {visibleBrowseEntries.map((entry, index) => (
          <ListRow
            key={entry.fullPath}
            title={entry.name}
            icon={
              <SymbolView
                name="folder"
                size={Platform.OS === "android" ? 24 : 17}
                tintColorClassName="accent-icon-muted"
                type="monochrome"
              />
            }
            isFirst={index === 0 && !browsePath.canBrowseUp}
            disabled={props.disabled}
            right={null}
            onPress={() => {
              void props.navigateToBrowsePath({
                browseDirectoryPath: browsePath.directoryPath,
                selectedDirectoryName: entry.name,
              });
            }}
          />
        ))}
      </ListSection>
    </>
  );
}

export type WorkspaceFolderTarget = ScopedThreadRef & {
  readonly mode: "directory" | "project-directory";
};

export function AddProjectLocalFolderScreen(props: {
  readonly environmentId?: string | string[];
  readonly workspace?: WorkspaceFolderTarget;
}) {
  const { workspace } = props;
  const environment = useEnvironmentFromParam(workspace?.environmentId ?? props.environmentId);
  const canCreateProject = useEnvironmentScope(
    environment?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const navigation = useNavigation();
  const createProject = useCreateProject(environment);
  const moveWorkspace = useAtomCommand(projectEnvironment.moveThreadWorkspace, {
    reportFailure: false,
  });
  const { isBrowseNavigating, navigateToBrowsePath, pathInput, setPathInput, resolveHomePath } =
    useBrowsePathInput(environment);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gt = useGT();
  const m = useMessages();

  const submitPath = async () => {
    if (!environment || !canCreateProject || isBrowseNavigating || isSubmitting) return;
    if (workspace && !canCreateProjectInEnvironment(environment.connectionState)) return;
    setError(null);
    const resolved = resolveAddProjectPath(
      {
        rawPath: pathInput,
        currentProjectCwd: null,
        platform: environment.platform,
      },
      m,
    );
    if (!resolved.ok) {
      setError(resolved.error);
      return;
    }

    setIsSubmitting(true);
    if (workspace !== undefined) {
      const result = await moveWorkspace({
        environmentId: workspace.environmentId,
        input: {
          threadId: workspace.threadId,
          target: { type: workspace.mode, path: resolved.path },
        },
      });
      setIsSubmitting(false);
      if (AsyncResult.isFailure(result)) {
        setError(errorMessage(Cause.squash(result.cause), m));
      } else if (navigation.isFocused()) {
        navigation.goBack();
      }
      return;
    }
    const originRoute = getActiveRoute(navigation);
    const lookupPath = resolved.path.startsWith("~")
      ? await resolveHomePath(resolved.path)
      : resolved.path;
    const result = await createProject(resolved.path, originRoute, lookupPath);
    if (result && AsyncResult.isFailure(result)) {
      setError(errorMessage(Cause.squash(result.cause), m));
    }
    setIsSubmitting(false);
  };

  return (
    <AddProjectShell
      title={
        workspace?.mode === "project-directory"
          ? gt`Change project folder`
          : workspace?.mode === "directory"
            ? gt`Choose a workspace folder`
            : gt`Browse folders`
      }
    >
      {error ? <ErrorBanner message={error} /> : null}
      {environment ? (
        <>
          {!canCreateProject ? (
            <ErrorBanner
              message={
                workspace
                  ? gt`This connection cannot change threads.`
                  : gt`This connection cannot add projects.`
              }
            />
          ) : null}
          {workspace ? (
            <Text className="text-sm text-foreground-secondary">{environment.label}</Text>
          ) : null}
          <ProjectPathInput value={pathInput} onChangeText={setPathInput} onSubmit={submitPath} />
          <PrimaryActionButton
            label={workspace ? gt`Use folder` : gt`Add project`}
            disabled={
              !canCreateProject ||
              isBrowseNavigating ||
              isSubmitting ||
              (workspace !== undefined &&
                !canCreateProjectInEnvironment(environment.connectionState))
            }
            onPress={submitPath}
            loading={isSubmitting}
          />
          <FolderBrowser
            environment={environment}
            navigateToBrowsePath={navigateToBrowsePath}
            pathInput={pathInput}
            setPathInput={setPathInput}
          />
        </>
      ) : (
        <EmptyEnvironmentState />
      )}
    </AddProjectShell>
  );
}

export function AddProjectDestinationScreen(props: {
  readonly environmentId?: string | string[];
  readonly remoteUrl?: string | string[];
  readonly repositoryTitle?: string | string[];
  readonly repositoryName?: string | string[];
  readonly prompt?: string | string[];
  readonly handoff?: (ScopedThreadRef & { readonly turnItemId?: TurnItemId }) | undefined;
  /** Folder below the repository root the cloned project opens at. */
  readonly subdirectory?: string;
}) {
  const environment = useEnvironmentFromParam(props.environmentId);
  const cloneProject = useCloneProject(environment);
  const rememberLocation = useRememberProjectLocation(environment);
  const startHandoff = useAtomCommand(threadHandoffEnvironment.start, { reportFailure: false });
  const [clonedProject, setClonedProject] = useState<ProjectId | null>(null);
  const startProjectClone = useAtomCommand(sourceControlEnvironment.startProjectClone, {
    reportFailure: false,
  });
  const checkAppAccess = useAtomCommand(sourceControlEnvironment.checkAppAccess, {
    reportFailure: false,
    reportDefect: false,
  });
  const navigation = useNavigation();
  const canWriteSourceControl = useEnvironmentScope(
    environment?.environmentId ?? null,
    AuthSourceControlWriteScope,
  );
  const canCreateProject = useEnvironmentScope(
    environment?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const canCloneProject = canWriteSourceControl && canCreateProject;
  const remoteUrl = stringParam(props.remoteUrl);
  const repositoryTitle = stringParam(props.repositoryTitle);
  const prompt = stringParam(props.prompt);
  const repositoryName = stringParam(props.repositoryName)?.trim() ?? "";
  const config = environment?.serverConfig ?? null;
  const locations = environment?.locations ?? [];
  const destinationIn = (location: ProjectLocation) =>
    getProjectLocationCloneDestination(location, config, remoteUrl ?? "", repositoryName);
  const cloneDirectoryName = remoteUrl
    ? getCloneDirectoryLeafName(remoteUrl, config?.settings.ghqCloneLayout === true, repositoryName)
    : repositoryName;
  const { isBrowseNavigating, navigateToBrowsePath, pathInput, setPathInput } = useBrowsePathInput(
    environment,
    cloneDirectoryName,
    locations[0] && destinationIn(locations[0]),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gt = useGT();
  const m = useMessages();

  const submitPath = async (destination = pathInput, location?: ProjectLocation) => {
    if (
      !environment ||
      !readEnvironmentScope(environment.environmentId, AuthSourceControlWriteScope) ||
      !readEnvironmentScope(environment.environmentId, AuthOrchestrationOperateScope) ||
      !remoteUrl ||
      isBrowseNavigating ||
      isSubmitting
    ) {
      return;
    }
    setError(null);
    const handoff = props.handoff;
    const targetId = environment.environmentId;
    const move = async (projectId: ProjectId) => {
      if (!handoff || !navigation.isFocused()) return;
      if (threadHasQueuedMessages(scopedThreadKey(handoff.environmentId, handoff.threadId))) {
        setError(
          gt`A message is still waiting to send from this device. Send or discard it first.`,
        );
        return;
      }
      const result = await startHandoff({
        environmentId: handoff.environmentId,
        input: {
          threadId: handoff.threadId,
          environmentId: targetId,
          projectId,
          ...(handoff.turnItemId === undefined ? {} : { turnItemId: handoff.turnItemId }),
        },
      });
      if (AsyncResult.isFailure(result)) setError(errorMessage(Cause.squash(result.cause), m));
      else if (navigation.isFocused()) {
        navigation.dispatch(StackActions.pop(handoff.turnItemId === undefined ? 2 : 1));
      }
    };
    if (clonedProject !== null) {
      setIsSubmitting(true);
      await move(clonedProject);
      setIsSubmitting(false);
      return;
    }
    if (!handoff) {
      setIsSubmitting(true);
      const failure = await cloneProject({
        remoteUrl,
        destination,
        prompt,
        subdirectory: props.subdirectory,
        onStarted: () => {
          if (location) rememberLocation(location);
        },
      });
      setIsSubmitting(false);
      setError(failure);
      return;
    }
    const resolved = resolveAddProjectPath(
      {
        rawPath: destination,
        currentProjectCwd: null,
        platform: environment.platform,
      },
      m,
    );
    if (!resolved.ok) {
      setError(resolved.error);
      return;
    }

    setIsSubmitting(true);
    const title = inferProjectTitleFromPath(resolved.path);
    const startResult = await startProjectClone({
      environmentId: environment.environmentId,
      input: {
        projectId: ProjectId.make(uuidv4()),
        title,
        createdAt: new Date().toISOString(),
        remoteUrl,
        destinationPath: resolved.path,
        ...(props.subdirectory ? { subdirectory: props.subdirectory } : {}),
      },
    });
    if (AsyncResult.isFailure(startResult)) {
      setError(errorMessage(Cause.squash(startResult.cause), m));
    } else {
      void suggestAppAccessForRemote(checkAppAccess, environment.environmentId, remoteUrl);
      const { projectId } = startResult.value;
      if (location) rememberLocation(location);
      const clone = await waitForHandoffClone(environment.environmentId, projectId);
      if (clone?.phase === "done") {
        setClonedProject(projectId);
        await move(projectId);
      } else {
        setError(clone?.error ?? gt`Could not start the clone.`);
      }
    }
    setIsSubmitting(false);
  };

  return (
    <AddProjectShell title={gt`Clone destination`}>
      {error ? <ErrorBanner message={error} /> : null}
      {repositoryTitle ? (
        <View className="rounded-[24px] bg-grouped-card px-4 py-3">
          <Text className="text-base font-aoki-bold">{repositoryTitle}</Text>
          <Text className="mt-0.5 text-xs text-foreground-muted" numberOfLines={2}>
            {remoteUrl}
          </Text>
        </View>
      ) : null}
      {environment ? (
        <>
          {clonedProject === null && remoteUrl ? (
            <ListSection>
              {locations.map((location, index) => (
                <ProjectLocationRow
                  key={location.kind}
                  action="clone"
                  name={cloneDirectoryName}
                  location={location.label}
                  disabled={!canCloneProject || isSubmitting}
                  isFirst={index === 0}
                  onPress={() => void submitPath(destinationIn(location), location)}
                />
              ))}
            </ListSection>
          ) : null}
          <ProjectPathInput
            value={pathInput}
            disabled={isSubmitting}
            onChangeText={setPathInput}
            onSubmit={() => void submitPath()}
          />
          <PrimaryActionButton
            label={
              clonedProject
                ? gt`Move`
                : props.handoff
                  ? gt`Add project and move`
                  : gt`Clone project`
            }
            disabled={!canCloneProject || isBrowseNavigating || isSubmitting || !remoteUrl}
            onPress={() => void submitPath()}
            loading={isSubmitting}
          />
          {!canCloneProject ? (
            <Text className="text-sm text-foreground-muted">
              {gt`This connection cannot clone projects.`}
            </Text>
          ) : null}
          <FolderBrowser
            environment={environment}
            navigateToBrowsePath={navigateToBrowsePath}
            pathInput={pathInput}
            setPathInput={setPathInput}
            pinnedDirectoryName={cloneDirectoryName}
            cloning={Boolean(remoteUrl)}
            disabled={isSubmitting}
          />
        </>
      ) : (
        <EmptyEnvironmentState />
      )}
    </AddProjectShell>
  );
}
