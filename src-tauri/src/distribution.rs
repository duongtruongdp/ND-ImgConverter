use serde::Serialize;

/// Distribution policy is selected at compile time. Direct is the safe default;
/// Store builds must opt in explicitly with Cargo's `store-profile` feature.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum DistributionProfile {
    Direct,
    Store,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DistributionPolicy {
    pub profile: &'static str,
    pub distribution_identity: &'static str,
    pub application_updates: &'static str,
    pub bundled_engines_only: bool,
    pub managed_engine_updates: bool,
    pub external_engine_overrides: bool,
    pub browser_cookie_import: bool,
    pub developer_support: bool,
    pub universal_downloader: bool,
}

pub(crate) const fn profile() -> DistributionProfile {
    #[cfg(feature = "store-profile")]
    {
        DistributionProfile::Store
    }
    #[cfg(not(feature = "store-profile"))]
    {
        DistributionProfile::Direct
    }
}

pub(crate) const fn is_store() -> bool {
    matches!(profile(), DistributionProfile::Store)
}

pub(crate) const fn allows_browser_cookie_import() -> bool {
    !is_store()
}

pub(crate) const fn allows_managed_engines() -> bool {
    !is_store()
}

pub(crate) const fn policy() -> DistributionPolicy {
    match profile() {
        DistributionProfile::Direct => DistributionPolicy {
            profile: "direct",
            distribution_identity: "direct",
            application_updates: "direct",
            bundled_engines_only: false,
            managed_engine_updates: true,
            external_engine_overrides: true,
            browser_cookie_import: true,
            developer_support: true,
            universal_downloader: true,
        },
        DistributionProfile::Store => DistributionPolicy {
            profile: "store",
            distribution_identity: "store-profile",
            application_updates: "microsoft-store",
            bundled_engines_only: true,
            managed_engine_updates: false,
            external_engine_overrides: false,
            browser_cookie_import: false,
            developer_support: false,
            universal_downloader: true,
        },
    }
}

pub(crate) fn reject_store_restricted(operation: &str) -> Result<(), String> {
    if is_store() {
        Err(format!(
            "{operation} is unavailable in the Microsoft Store profile."
        ))
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn policy_is_internally_consistent() {
        let value = policy();
        assert_eq!(value.profile, if is_store() { "store" } else { "direct" });
        assert_eq!(value.developer_support, !is_store());
        assert_eq!(value.browser_cookie_import, !is_store());
        assert_eq!(value.managed_engine_updates, !is_store());
    }
}
