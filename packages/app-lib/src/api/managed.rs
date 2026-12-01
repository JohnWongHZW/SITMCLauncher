//! Server-managed game instances.
//!
//! The society backend publishes a manifest that declares which instances a player
//! may launch, at which `revision`, and from which pack file. This module keeps
//! the local record of those instances, downloads their packs, and gates
//! launching on the recorded revision. The manifest service is optional at
//! runtime: a failed sync keeps the previous snapshot and the previous records.
//!
//! See `docs/launcher-protocol.md` for the contract these types mirror.

use crate::State;
use crate::state::InstanceInstallStage;
use crate::util::fetch::INSECURE_REQWEST_CLIENT;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Highest manifest schema this build understands. A manifest that declares a
/// higher schema is rejected instead of being partially interpreted.
const SUPPORTED_MANIFEST_SCHEMA: u32 = 1;

/// Only pack format the existing pack install pipeline can consume.
const MRPACK_KIND: &str = "mrpack";

/// Longest managed instance id accepted, matching the manifest contract.
const MAX_INSTANCE_ID_LEN: usize = 64;

/// One manifest document as served by the society backend.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ManagedManifest {
    #[serde(default)]
    pub schema: u32,
    #[serde(default)]
    pub generated_at: Option<String>,
    #[serde(default)]
    pub launcher: Option<ManagedLauncherPolicy>,
    #[serde(default)]
    pub instances: Vec<ManagedInstanceSpec>,
}

/// Launcher update policy carried by a manifest.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ManagedLauncherPolicy {
    #[serde(default)]
    pub min_version: Option<String>,
    #[serde(default)]
    pub latest_version: Option<String>,
    #[serde(default)]
    pub force_update: bool,
}

/// One managed instance declared by a manifest.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ManagedInstanceSpec {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub icon_url: Option<String>,
    #[serde(default)]
    pub sort: i32,
    pub revision: i64,
    pub minecraft: ManagedMinecraftSpec,
    /// Absent for a server-only instance: the player joins it, and there is
    /// nothing for the launcher to download. A manifest is still valid when this
    /// is `null`, so one such entry cannot take every other instance with it.
    #[serde(default)]
    pub pack: Option<ManagedPackSpec>,
    #[serde(default)]
    pub server: Option<ManagedServerSpec>,
    #[serde(default = "default_required")]
    pub required: bool,
}

/// Game and loader versions a managed instance must be installed with.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ManagedMinecraftSpec {
    pub game_version: String,
    #[serde(default)]
    pub loader: Option<String>,
    #[serde(default)]
    pub loader_version: Option<String>,
}

/// Where the content of a managed instance comes from.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ManagedPackSpec {
    pub kind: String,
    pub url: String,
    #[serde(default)]
    pub sha1: Option<String>,
    #[serde(default)]
    pub size: Option<u64>,
}

/// Server a managed instance connects to on launch.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ManagedServerSpec {
    pub address: String,
    #[serde(default)]
    pub port: Option<u16>,
}

fn default_required() -> bool {
    true
}

/// Instances the society's friend sites publish for this launcher.
///
/// The backend aggregates its peers and groups the same per-instance shape the
/// manifest uses by source site, so a player can see which society recommends
/// each instance. Nothing here is required, owned or updated by the local
/// server: a friend instance is installed as an ordinary local instance only
/// when the player asks for it.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct FriendsDocument {
    #[serde(default)]
    pub schema: u32,
    #[serde(default)]
    pub generated_at: Option<String>,
    #[serde(default)]
    pub sites: Vec<FriendSite>,
}

/// One friend site and the instances it recommends.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct FriendSite {
    pub site_id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub domain: Option<String>,
    #[serde(default)]
    pub manifest_url: Option<String>,
    /// Whether the local server's last poll of this site failed.
    #[serde(default)]
    pub stale: bool,
    #[serde(default)]
    pub instances: Vec<FriendInstance>,
}

/// One instance a friend site recommends.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct FriendInstance {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub icon_url: Option<String>,
    #[serde(default)]
    pub sort: i32,
    /// Absent when the entry has no downloadable pack.
    #[serde(default)]
    pub revision: Option<i64>,
    #[serde(default)]
    pub minecraft: Option<ManagedMinecraftSpec>,
    #[serde(default)]
    pub pack: Option<ManagedPackSpec>,
    #[serde(default)]
    pub server: Option<ManagedServerSpec>,
    #[serde(default)]
    pub required: bool,
}

/// Outcome of reconciling a manifest with the local records.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ManagedSyncReport {
    pub schema: u32,
    #[serde(default)]
    pub launcher: Option<ManagedLauncherPolicy>,
    pub instances: Vec<ManagedInstanceAction>,
}

/// What the launcher should do with one managed instance.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ManagedInstanceAction {
    pub spec: ManagedInstanceSpec,
    #[serde(default)]
    pub instance_id: Option<String>,
    #[serde(default)]
    pub applied_revision: Option<i64>,
    pub action: ManagedInstanceActionKind,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, Eq, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ManagedInstanceActionKind {
    Create,
    Update,
    Current,
    Retired,
}

/// Local record of one managed instance.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct ManagedInstanceRecord {
    pub server_instance_id: String,
    pub instance_id: String,
    pub revision: i64,
    pub target_revision: i64,
    pub name: String,
    pub description: String,
    pub icon_url: String,
    pub sort: i32,
    pub required: bool,
    pub retired: bool,
    pub server_address: String,
    pub server_port: u16,
    pub updated: i64,
}

#[derive(sqlx::FromRow)]
struct ManagedInstanceRow {
    server_instance_id: String,
    instance_id: String,
    revision: i64,
    target_revision: i64,
    name: String,
    description: String,
    icon_url: String,
    sort: i64,
    required: i64,
    retired: i64,
    server_address: String,
    server_port: i64,
    updated: i64,
}

#[derive(sqlx::FromRow)]
struct ManagedGateRow {
    server_instance_id: String,
    revision: i64,
    target_revision: i64,
    retired: i64,
}

impl From<ManagedInstanceRow> for ManagedInstanceRecord {
    fn from(row: ManagedInstanceRow) -> Self {
        Self {
            server_instance_id: row.server_instance_id,
            instance_id: row.instance_id,
            revision: row.revision,
            target_revision: row.target_revision,
            name: row.name,
            description: row.description,
            icon_url: row.icon_url,
            sort: clamp_i32(row.sort),
            required: row.required != 0,
            retired: row.retired != 0,
            server_address: row.server_address,
            server_port: clamp_u16(row.server_port),
            updated: row.updated,
        }
    }
}

/// Fetches and parses the manifest.
///
/// A manifest that declares a schema newer than the one this build implements
/// is rejected, so a stale launcher cannot silently install the wrong content.
#[tracing::instrument]
pub async fn fetch_manifest(
    manifest_url: &str,
) -> crate::Result<ManagedManifest> {
    let body = fetch_json_body(manifest_url).await?;
    parse_manifest(manifest_url, &body)
}

/// Fetches the friend-site catalog from the first address that answers.
///
/// The backend serves the same document at a launcher-facing and a versioned
/// path, so both are tried in the order given; a build only has to reach one of
/// them for friend recommendations to appear.
#[tracing::instrument(skip(urls))]
pub async fn fetch_friends(urls: &[String]) -> crate::Result<FriendsDocument> {
    let mut last_error = None;

    for url in urls
        .iter()
        .map(|url| url.trim())
        .filter(|url| !url.is_empty())
    {
        match fetch_json_body(url).await {
            Ok(body) => return parse_friends(url, &body),
            Err(error) => {
                tracing::warn!(
                    url,
                    error = %error,
                    "Friend catalog address did not answer"
                );
                last_error = Some(error);
            }
        }
    }

    Err(last_error.unwrap_or_else(|| {
        crate::ErrorKind::InputError(
            "No friend catalog address is configured".to_string(),
        )
        .as_error()
    }))
}

fn parse_friends(url: &str, body: &str) -> crate::Result<FriendsDocument> {
    let document: FriendsDocument =
        serde_json::from_str(body).map_err(|error| {
            crate::ErrorKind::InputError(format!(
                "Friend catalog from {url} is not valid JSON: {error}"
            ))
            .as_error()
        })?;

    if document.schema > SUPPORTED_MANIFEST_SCHEMA {
        return Err(crate::ErrorKind::InputError(format!(
            "The friend catalog requires schema {}, but this launcher only supports schema {SUPPORTED_MANIFEST_SCHEMA}; update the launcher",
            document.schema
        ))
        .as_error());
    }

    Ok(document)
}

/// Fetches the manifest, reconciles it with the local managed instance
/// records, and reports what should happen to every managed instance.
///
/// This does not download packs or create instances: the caller uses the
/// reported `instance_id` with the existing instance and pack install commands.
#[tracing::instrument]
pub async fn sync_manifest(
    manifest_url: &str,
) -> crate::Result<ManagedSyncReport> {
    let state = State::get().await?;
    let body = fetch_json_body(manifest_url).await?;
    let parsed = parse_manifest(manifest_url, &body)?;

    let ManagedManifest {
        schema,
        launcher,
        instances,
        ..
    } = parsed;

    // Reject a malformed manifest before replacing the cached snapshot, so a
    // server mistake keeps the last manifest that was known to be usable.
    for spec in &instances {
        validate_managed_spec(spec)?;
    }

    store_manifest_body(&state, manifest_url, &body).await?;

    let updated = Utc::now().timestamp();
    let mut actions = Vec::with_capacity(instances.len());

    for spec in &instances {
        let Some(pack) = spec.pack.as_ref() else {
            // A server-only instance has nothing to install, so there is no
            // switch to act on. It stays in the manifest and out of the local
            // records rather than turning into an install that cannot finish.
            tracing::info!(
                server_instance_id = %spec.id,
                "Managed instance declares no pack; it is not installed locally"
            );
            continue;
        };

        if pack.kind != MRPACK_KIND {
            tracing::warn!(
                server_instance_id = %spec.id,
                pack_kind = %pack.kind,
                "Managed instance uses a pack format this launcher cannot install"
            );
        }

        let existing = load_row(&state, &spec.id).await?;
        let applied = existing.as_ref().map(|row| row.revision);
        let instance_id = existing
            .as_ref()
            .map(|row| row.instance_id.clone())
            .filter(|value| !value.is_empty());
        let target = match applied {
            Some(applied) if applied > spec.revision => {
                tracing::warn!(
                    server_instance_id = %spec.id,
                    applied,
                    requested = spec.revision,
                    "Refusing a managed instance revision downgrade"
                );
                applied
            }
            _ => spec.revision,
        };
        store_spec(&state, spec, target, updated).await?;

        // A record alone is not proof that the instance is usable: the local
        // instance may have been deleted, or an earlier install may never have
        // finished. Both have to end in an install, and only the local instance
        // can tell the difference, so it is consulted here rather than trusted
        // from the record.
        let linked_stage = match instance_id.as_deref() {
            Some(local_id) => crate::state::get_instance(local_id, &state.pool)
                .await?
                .map(|metadata| metadata.instance.install_stage),
            None => None,
        };

        let (action, resolved_instance_id) =
            match (instance_id.as_deref(), applied) {
                (None, _) => (ManagedInstanceActionKind::Create, None),
                (Some(_), Some(_)) if linked_stage.is_none() => {
                    (ManagedInstanceActionKind::Create, None)
                }
                (Some(_), Some(applied))
                    if applied == target
                        && linked_stage
                            == Some(InstanceInstallStage::Installed) =>
                {
                    (ManagedInstanceActionKind::Current, instance_id)
                }
                (Some(_), _) => {
                    (ManagedInstanceActionKind::Update, instance_id)
                }
            };
        actions.push(ManagedInstanceAction {
            spec: spec.clone(),
            instance_id: resolved_instance_id,
            applied_revision: applied,
            action,
        });
    }

    let declared: HashSet<&str> =
        instances.iter().map(|spec| spec.id.as_str()).collect();
    for row in list_rows(&state).await? {
        if row.retired != 0
            || declared.contains(row.server_instance_id.as_str())
        {
            continue;
        }

        retire_instance(&state.pool, &row.server_instance_id, updated).await?;
    }

    actions.sort_by(|left, right| {
        left.spec
            .sort
            .cmp(&right.spec.sort)
            .then_with(|| left.spec.name.cmp(&right.spec.name))
    });

    Ok(ManagedSyncReport {
        schema,
        launcher,
        instances: actions,
    })
}

/// Local records of every known managed instance, ordered for display.
#[tracing::instrument]
pub async fn list_managed_instances()
-> crate::Result<Vec<ManagedInstanceRecord>> {
    let state = State::get().await?;
    Ok(list_rows(&state)
        .await?
        .into_iter()
        .map(ManagedInstanceRecord::from)
        .collect())
}

/// The society instance that owns a local instance, and whether the server requires
/// it.
///
/// The flag decides two things on the client: a required instance is installed
/// without asking and may not be deleted, while an optional one is only
/// downloaded once the player starts it and can be deleted again.
pub struct ManagedOwner {
    pub server_instance_id: String,
    pub required: bool,
    pub retired: bool,
}

/// Looks up the society instance owning a local instance, if any.
#[tracing::instrument]
pub async fn managed_owner(
    instance_id: &str,
) -> crate::Result<Option<ManagedOwner>> {
    let state = State::get().await?;

    let row = sqlx::query_as::<_, (String, i64, i64)>(
        "SELECT server_instance_id, required, retired FROM managed_instances
         WHERE instance_id = ? LIMIT 1",
    )
    .bind(instance_id)
    .fetch_optional(&state.pool)
    .await?;

    Ok(
        row.map(|(server_instance_id, required, retired)| ManagedOwner {
            server_instance_id,
            required: required != 0,
            retired: retired != 0,
        }),
    )
}

/// Returns the revision a managed slot currently holds on disk.
///
/// `None` means the slot is unbound (never installed, or its instance was
/// deleted), which is why a stale revision may still be retried then.
#[tracing::instrument]
pub async fn managed_revision(
    server_instance_id: &str,
) -> crate::Result<Option<i64>> {
    let state = State::get().await?;

    let row = sqlx::query_as::<_, (i64,)>(
        "SELECT revision FROM managed_instances
         WHERE server_instance_id = ? AND instance_id != '' LIMIT 1",
    )
    .bind(server_instance_id)
    .fetch_optional(&state.pool)
    .await?;

    Ok(row.map(|(revision,)| revision))
}

/// Records that the local instance now holds the given applied revision.
///
/// The required `target_revision` is owned by [`sync_manifest`], so a manifest
/// that moved on while the install was running still forces another update.
#[tracing::instrument]
pub async fn mark_instance_installed(
    server_instance_id: &str,
    instance_id: &str,
    revision: i64,
) -> crate::Result<()> {
    let state = State::get().await?;
    let result = sqlx::query(
        "UPDATE managed_instances
         SET instance_id = ?, revision = ?, updated = ?
         WHERE server_instance_id = ?",
    )
    .bind(instance_id)
    .bind(revision)
    .bind(Utc::now().timestamp())
    .bind(server_instance_id)
    .execute(&state.pool)
    .await?;

    if result.rows_affected() == 0 {
        return Err(crate::ErrorKind::InputError(format!(
            "Unknown managed instance {server_instance_id}; sync the instance manifest first"
        ))
        .as_error());
    }

    Ok(())
}

/// Records which local instance represents a managed instance.
///
/// The caller invokes this after the pack install job for `revision` has
/// settled successfully, so the applied revision is stored together with the
/// instance id. `target_revision` is left to [`sync_manifest`]: a manifest that
/// moved on while the install was running still forces another update.
#[tracing::instrument]
pub async fn register_instance(
    server_instance_id: &str,
    instance_id: &str,
    revision: i64,
) -> crate::Result<()> {
    let state = State::get().await?;
    let mut connection = state.pool.acquire().await?;
    register_instance_on_connection(
        server_instance_id,
        instance_id,
        revision,
        &mut connection,
    )
    .await
}

pub(crate) async fn register_instance_on_connection(
    server_instance_id: &str,
    instance_id: &str,
    revision: i64,
    connection: &mut sqlx::SqliteConnection,
) -> crate::Result<()> {
    sqlx::query(
        "INSERT INTO managed_instances (
            server_instance_id, instance_id, revision, target_revision, name,
            updated
         )
         VALUES (?, ?, ?, ?, '', ?)
         ON CONFLICT(server_instance_id) DO UPDATE SET
           instance_id = excluded.instance_id,
           revision = excluded.revision,
           updated = excluded.updated
         WHERE excluded.revision >= managed_instances.revision",
    )
    .bind(server_instance_id)
    .bind(instance_id)
    .bind(revision)
    .bind(revision)
    .bind(Utc::now().timestamp())
    .execute(connection)
    .await?;

    Ok(())
}

/// Launch gate: rejects a managed instance that is retired, not installed, or
/// not installed at the revision the manifest currently requires.
///
/// Only local state is read, so the gate never blocks a launch on the network.
/// Instances that are not managed pass through unchanged.
#[tracing::instrument]
pub async fn ensure_instance_runnable(instance_id: &str) -> crate::Result<()> {
    let state = State::get().await?;
    let rows = sqlx::query_as::<_, ManagedGateRow>(
        "SELECT server_instance_id, revision, target_revision, retired
         FROM managed_instances
         WHERE instance_id = ?",
    )
    .bind(instance_id)
    .fetch_all(&state.pool)
    .await?;

    if rows.is_empty() {
        return Ok(());
    }

    for row in &rows {
        if row.retired != 0 {
            return Err(crate::ErrorKind::LauncherError(format!(
                "Managed instance {} is no longer offered by the server and cannot be launched",
                row.server_instance_id
            ))
            .as_error());
        }
        if row.revision != row.target_revision {
            return Err(crate::ErrorKind::LauncherError(format!(
                "Managed instance {} must be updated from revision {} to revision {} before it can be launched",
                row.server_instance_id, row.revision, row.target_revision
            ))
            .as_error());
        }
    }

    let stage = crate::state::get_instance(instance_id, &state.pool)
        .await?
        .map(|metadata| metadata.instance.install_stage);
    if stage != Some(InstanceInstallStage::Installed) {
        return Err(crate::ErrorKind::InstanceNotReady {
            instance_id: instance_id.to_string(),
            stage: stage
                .map(|stage| stage.as_str().to_string())
                .unwrap_or_else(|| "not_installed".to_string()),
        }
        .as_error());
    }

    Ok(())
}

/// Rejects an identifier that could escape a directory or that no server should
/// ever emit.
///
/// A featured entry can come from a friend site and carries that site's prefix,
/// e.g. `ysumc:survival`, so a colon is a normal part of an id. The id is a
/// database key in this module and never becomes a path, but separators and
/// traversal are still refused so it cannot become one by accident later.
fn validate_server_instance_id(value: &str) -> crate::Result<()> {
    let safe = !value.is_empty()
        && value.len() <= MAX_INSTANCE_ID_LEN
        && value != "."
        && value != ".."
        && value.bytes().all(|byte| {
            byte.is_ascii_alphanumeric()
                || matches!(byte, b'-' | b'_' | b':' | b'.')
        });
    if !safe {
        return Err(crate::ErrorKind::InputError(format!(
            "Managed instance id \"{value}\" is not a usable identifier"
        ))
        .as_error());
    }
    Ok(())
}

fn validate_managed_spec(spec: &ManagedInstanceSpec) -> crate::Result<()> {
    validate_server_instance_id(&spec.id)?;
    if spec.revision < 0 {
        return Err(crate::ErrorKind::InputError(format!(
            "Managed instance {} declares a negative revision",
            spec.id
        ))
        .as_error());
    }
    if spec.minecraft.game_version.trim().is_empty() {
        return Err(crate::ErrorKind::InputError(format!(
            "Managed instance {} does not declare a Minecraft game version",
            spec.id
        ))
        .as_error());
    }
    if let Some(pack) = spec.pack.as_ref()
        && pack.url.trim().is_empty()
    {
        return Err(crate::ErrorKind::InputError(format!(
            "Managed instance {} does not declare a pack URL",
            spec.id
        ))
        .as_error());
    }
    Ok(())
}

fn validate_manifest_schema(schema: u32) -> crate::Result<()> {
    if schema > SUPPORTED_MANIFEST_SCHEMA {
        return Err(crate::ErrorKind::InputError(format!(
            "The instance manifest requires schema {schema}, but this launcher only supports schema {SUPPORTED_MANIFEST_SCHEMA}; update the launcher"
        ))
        .as_error());
    }
    if schema == 0 {
        return Err(crate::ErrorKind::InputError(
            "The instance manifest does not declare a schema version"
                .to_string(),
        )
        .as_error());
    }
    Ok(())
}

/// Body and validator of the last successful fetch, per address.
///
/// The manifest answers with a strong `ETag`, so re-sending it as
/// `If-None-Match` turns an unchanged document into an empty `304` and the body
/// already in hand is reused. The cache lives in memory because it only has to
/// survive between syncs in one run; the previous manifest is persisted
/// separately as the fallback for a failed fetch.
static MANIFEST_VALIDATORS: std::sync::OnceLock<
    dashmap::DashMap<String, (String, String)>,
> = std::sync::OnceLock::new();

fn manifest_validators() -> &'static dashmap::DashMap<String, (String, String)>
{
    MANIFEST_VALIDATORS.get_or_init(dashmap::DashMap::new)
}

/// How long to wait before the single retry of a rate-limited request, used when
/// the server sends no usable `Retry-After`.
const RATE_LIMIT_FALLBACK_WAIT: std::time::Duration =
    std::time::Duration::from_secs(5);

async fn fetch_json_body(url: &str) -> crate::Result<String> {
    let cached = manifest_validators()
        .get(url)
        .map(|entry| entry.value().clone());

    match request_json_body(url, cached.as_ref().map(|(etag, _)| etag.as_str()))
        .await?
    {
        JsonBody::Fresh(body) => Ok(body),
        JsonBody::NotModified => {
            cached.map(|(_, body)| body).ok_or_else(|| {
                crate::ErrorKind::HttpError {
                    status: 304,
                    method: "GET".to_string(),
                    url: url.to_string(),
                }
                .as_error()
            })
        }
        JsonBody::RateLimited { wait } => {
            // One retry, after the wait the server asked for: the manifest is
            // small and the limit resets quickly, so giving up immediately would
            // leave a player without instances for no reason.
            tokio::time::sleep(wait).await;
            match request_json_body(
                url,
                cached.as_ref().map(|(etag, _)| etag.as_str()),
            )
            .await?
            {
                JsonBody::Fresh(body) => Ok(body),
                JsonBody::NotModified => cached
                    .map(|(_, body)| body)
                    .ok_or_else(|| rate_limited_error(url)),
                JsonBody::RateLimited { .. } => Err(rate_limited_error(url)),
            }
        }
    }
}

fn rate_limited_error(url: &str) -> crate::Error {
    crate::ErrorKind::HttpError {
        status: 429,
        method: "GET".to_string(),
        url: url.to_string(),
    }
    .as_error()
}

enum JsonBody {
    Fresh(String),
    NotModified,
    RateLimited { wait: std::time::Duration },
}

async fn request_json_body(
    url: &str,
    etag: Option<&str>,
) -> crate::Result<JsonBody> {
    let mut request = INSECURE_REQWEST_CLIENT
        .get(url)
        .header(reqwest::header::ACCEPT, "application/json");
    if let Some(etag) = etag {
        request = request.header(reqwest::header::IF_NONE_MATCH, etag);
    }

    let response = request.send().await?;
    let status = response.status();

    if status == reqwest::StatusCode::NOT_MODIFIED {
        return Ok(JsonBody::NotModified);
    }

    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Ok(JsonBody::RateLimited {
            wait: retry_after(&response),
        });
    }

    if !status.is_success() {
        return Err(crate::ErrorKind::HttpError {
            status: status.as_u16(),
            method: "GET".to_string(),
            url: url.to_string(),
        }
        .as_error());
    }

    let etag = response
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);

    let body = response.text().await?;
    if let Some(etag) = etag {
        manifest_validators().insert(url.to_string(), (etag, body.clone()));
    }

    Ok(JsonBody::Fresh(body))
}

/// Reads `Retry-After`, which the server sends as a number of seconds.
fn retry_after(response: &reqwest::Response) -> std::time::Duration {
    response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim().parse::<u64>().ok())
        .map(std::time::Duration::from_secs)
        .map(|wait| wait.min(std::time::Duration::from_secs(60)))
        .unwrap_or(RATE_LIMIT_FALLBACK_WAIT)
}

fn parse_manifest(
    manifest_url: &str,
    body: &str,
) -> crate::Result<ManagedManifest> {
    let manifest: ManagedManifest =
        serde_json::from_str(body).map_err(|error| {
            crate::ErrorKind::InputError(format!(
                "Manifest from {manifest_url} is not valid JSON: {error}"
            ))
            .as_error()
        })?;
    validate_manifest_schema(manifest.schema)?;
    Ok(manifest)
}

async fn load_row(
    state: &State,
    server_instance_id: &str,
) -> crate::Result<Option<ManagedInstanceRow>> {
    Ok(sqlx::query_as::<_, ManagedInstanceRow>(
        "SELECT server_instance_id, instance_id, revision, target_revision,
                name, description, icon_url, sort, required, retired,
                server_address, server_port, updated
         FROM managed_instances
         WHERE server_instance_id = ?",
    )
    .bind(server_instance_id)
    .fetch_optional(&state.pool)
    .await?)
}

async fn list_rows(state: &State) -> crate::Result<Vec<ManagedInstanceRow>> {
    Ok(sqlx::query_as::<_, ManagedInstanceRow>(
        "SELECT server_instance_id, instance_id, revision, target_revision,
                name, description, icon_url, sort, required, retired,
                server_address, server_port, updated
         FROM managed_instances
         ORDER BY sort ASC, name ASC",
    )
    .fetch_all(&state.pool)
    .await?)
}

async fn store_spec(
    state: &State,
    spec: &ManagedInstanceSpec,
    target_revision: i64,
    updated: i64,
) -> crate::Result<()> {
    let description = spec.description.as_deref().unwrap_or("");
    let icon_url = spec.icon_url.as_deref().unwrap_or("");
    let server_address = spec
        .server
        .as_ref()
        .map(|server| server.address.as_str())
        .unwrap_or("");
    let server_port = spec
        .server
        .as_ref()
        .and_then(|server| server.port)
        .map(i64::from)
        .unwrap_or(0);

    sqlx::query(
        "INSERT OR IGNORE INTO managed_instances (
            server_instance_id, instance_id, revision, target_revision, name,
            description, icon_url, sort, required, retired, server_address,
            server_port, updated
         )
         VALUES (?, '', 0, ?, ?, ?, ?, ?, ?, FALSE, ?, ?, ?)",
    )
    .bind(&spec.id)
    .bind(target_revision)
    .bind(&spec.name)
    .bind(description)
    .bind(icon_url)
    .bind(i64::from(spec.sort))
    .bind(i64::from(spec.required))
    .bind(server_address)
    .bind(i64::from(server_port))
    .bind(updated)
    .execute(&state.pool)
    .await?;

    sqlx::query(
        "UPDATE managed_instances
         SET target_revision = ?, name = ?, description = ?, icon_url = ?,
             sort = ?, required = ?, retired = FALSE, server_address = ?,
             server_port = ?, updated = ?
         WHERE server_instance_id = ?",
    )
    .bind(target_revision)
    .bind(&spec.name)
    .bind(description)
    .bind(icon_url)
    .bind(i64::from(spec.sort))
    .bind(i64::from(spec.required))
    .bind(server_address)
    .bind(i64::from(server_port))
    .bind(updated)
    .bind(&spec.id)
    .execute(&state.pool)
    .await?;

    Ok(())
}

async fn retire_instance(
    pool: &sqlx::SqlitePool,
    server_instance_id: &str,
    updated: i64,
) -> crate::Result<()> {
    sqlx::query(
        "UPDATE managed_instances SET retired = TRUE, updated = ?
         WHERE server_instance_id = ? AND retired = FALSE",
    )
    .bind(updated)
    .bind(server_instance_id)
    .execute(pool)
    .await?;
    Ok(())
}

async fn store_manifest_body(
    state: &State,
    manifest_url: &str,
    body: &str,
) -> crate::Result<()> {
    sqlx::query(
        "INSERT INTO managed_manifest_cache (manifest_url, body, updated)
         VALUES (?, ?, ?)
         ON CONFLICT(manifest_url) DO UPDATE SET
           body = excluded.body,
           updated = excluded.updated",
    )
    .bind(manifest_url)
    .bind(body)
    .bind(Utc::now().timestamp())
    .execute(&state.pool)
    .await?;
    Ok(())
}

fn clamp_i32(value: i64) -> i32 {
    value.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
}

fn clamp_u16(value: i64) -> u16 {
    value.clamp(0, i64::from(u16::MAX)) as u16
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn retiring_keeps_the_instance_binding_and_applied_revision() {
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query(
            "CREATE TABLE managed_instances (server_instance_id TEXT PRIMARY KEY,
             instance_id TEXT, revision INTEGER, retired INTEGER, updated INTEGER)",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO managed_instances VALUES ('club', 'local', 7, 0, 0)",
        )
        .execute(&pool)
        .await
        .unwrap();

        retire_instance(&pool, "club", 1).await.unwrap();
        retire_instance(&pool, "club", 2).await.unwrap();

        let row: (String, i64, i64, i64) = sqlx::query_as(
            "SELECT instance_id, revision, retired, updated FROM managed_instances
             WHERE server_instance_id = 'club'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(row, ("local".to_string(), 7, 1, 1));
    }

    #[test]
    fn accepts_the_supported_manifest_schema() {
        assert!(validate_manifest_schema(SUPPORTED_MANIFEST_SCHEMA).is_ok());
    }

    #[test]
    fn rejects_a_missing_or_newer_manifest_schema() {
        assert!(
            validate_manifest_schema(SUPPORTED_MANIFEST_SCHEMA + 1).is_err()
        );
        assert!(validate_manifest_schema(0).is_err());
    }

    #[test]
    fn rejects_identifiers_that_could_escape_the_cache_directory() {
        assert!(validate_server_instance_id("survival-12_a").is_ok());
        assert!(validate_server_instance_id("").is_err());
        assert!(validate_server_instance_id("../escape").is_err());
        assert!(validate_server_instance_id("a/b").is_err());
        assert!(validate_server_instance_id("a\\b").is_err());
        assert!(validate_server_instance_id(".").is_err());
        assert!(validate_server_instance_id("..").is_err());
        assert!(
            validate_server_instance_id(&"a".repeat(MAX_INSTANCE_ID_LEN + 1))
                .is_err()
        );
    }

    #[test]
    fn accepts_a_featured_instance_from_a_friend_site() {
        // A featured entry keeps the prefix of the site it came from, so the id
        // the society publishes for YSUMC's SkyExplorer is `ysumc:skyexploer`.
        // Rejecting the colon rejected the whole manifest, which hid every
        // instance rather than just that one.
        assert!(validate_server_instance_id("ysumc:skyexploer").is_ok());

        let body = r#"{
            "schema": 1,
            "launcher": { "min_version": null, "latest_version": null, "force_update": false },
            "instances": [{
                "id": "ysumc:skyexploer",
                "name": "SkyExplorer",
                "description": null,
                "icon_url": null,
                "sort": -1,
                "revision": 3,
                "minecraft": {
                    "game_version": "1.21.1",
                    "loader": "neoforge",
                    "loader_version": "21.1.249"
                },
                "pack": {
                    "kind": "mrpack",
                    "url": "https://example.invalid/pack.mrpack",
                    "sha1": null,
                    "size": null
                },
                "server": { "address": "game.example.invalid", "port": 50003 },
                "required": false
            }]
        }"#;

        let manifest = parse_manifest("https://example.invalid/manifest", body)
            .expect("a featured entry is part of the contract");
        let featured = &manifest.instances[0];

        assert_eq!(featured.id, "ysumc:skyexploer");
        assert_eq!(featured.sort, -1);
        validate_managed_spec(featured)
            .expect("the featured entry is installable");
    }

    #[test]
    fn parses_the_friend_catalog_the_backend_serves() {
        // Copied from `GET /api/launcher/friends`, including the fields a
        // launcher never reads, so an added field cannot break the page.
        let body = r#"{
            "schema": 1,
            "generated_at": "2026-10-22T04:34:31Z",
            "sites": [{
                "site_id": "yda",
                "name": "余梦",
                "description": "余梦的公共服务器",
                "domain": "mc.yudream.app",
                "manifest_url": "https://mc.yudream.app/.well-known/mc-interop-v1.json",
                "stale": false,
                "instances": [{
                    "id": "pixel",
                    "name": "像素整合包",
                    "description": "轻量像素风整合包",
                    "icon_url": null,
                    "sort": 1,
                    "revision": 3,
                    "minecraft": {
                        "game_version": "1.20.1",
                        "loader": "fabric",
                        "loader_version": "0.15.11"
                    },
                    "pack": {
                        "kind": "mrpack",
                        "url": "https://skin.sitmc.club/api/launcher/packs/pixelsit/3",
                        "sha1": "9a7b6c5d4e3f201182736455463728190a1b2c3d",
                        "size": 48201122
                    },
                    "server": { "address": "pixel.sitmc.club", "port": 25565 },
                    "required": false,
                    "unknown_future_field": true
                }, {
                    "id": "creative",
                    "name": "创造服",
                    "description": null,
                    "icon_url": null,
                    "sort": 2,
                    "revision": null,
                    "minecraft": { "game_version": "26.2", "loader": null },
                    "pack": null,
                    "server": { "address": "build.sitmc.club", "port": null },
                    "required": false
                }]
            }]
        }"#;

        let document =
            parse_friends("https://skin.sitmc.club/api/launcher/friends", body)
                .expect("the served document parses");

        assert_eq!(document.sites.len(), 1);
        let site = &document.sites[0];
        assert_eq!(site.site_id, "yda");
        assert_eq!(site.instances.len(), 2);

        let installable = &site.instances[0];
        assert_eq!(
            installable.pack.as_ref().map(|pack| pack.kind.as_str()),
            Some("mrpack")
        );
        assert_eq!(installable.revision, Some(3));
        assert_eq!(
            installable
                .minecraft
                .as_ref()
                .and_then(|minecraft| minecraft.loader.as_deref()),
            Some("fabric")
        );

        // An entry without a pack is a server-only recommendation: it parses,
        // and installing it is refused by the caller.
        assert!(site.instances[1].pack.is_none());
        assert_eq!(site.instances[1].revision, None);
    }

    #[test]
    fn accepts_an_empty_friend_catalog() {
        let document = parse_friends(
            "https://skin.sitmc.club/api/launcher/friends",
            r#"{"schema":1,"generated_at":"2026-10-22T04:34:31Z","sites":[]}"#,
        )
        .expect("an empty catalog is valid");

        assert!(document.sites.is_empty());
    }

    #[test]
    fn rejects_a_friend_catalog_from_a_newer_backend() {
        assert!(
            parse_friends("https://example.test/friends", r#"{"schema":2}"#)
                .is_err()
        );
    }
}
