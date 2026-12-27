# LSF-WebManage manuals

| Reader | Start here | Related procedures |
| --- | --- | --- |
| New operator | [Browser workflows](OVERVIEW.md) | [Terminal manual](TUI-GUIDE.md), [drain and reboot](MONITORING.md) |
| Installer | [Choose integrations](FEATURES.md) | [LSF only](FEATURES.md#lsf-only), [single vendor](FEATURES.md#hardware-health-with-one-vendor), [read-only reports](FEATURES.md#read-files-without-appliance-access) |
| Service administrator | [Installation, TLS and rollback](INSTALLATION.md) | [Site settings](ADAPTING.md), [environment template](../.env.example), [security](../SECURITY.md) |
| Cluster administrator | [LSF](LSF-INTEGRATION.md) | [Shell and Spectrum Scale](BASH-INTEGRATION.md), [notifications](NOTIFICATIONS.md) |
| Reporting analyst | [Usage, CSV and Grafana](REPORTS.md) | [Report endpoints](API-REFERENCE.md#reports) |
| Monitoring engineer | [Zabbix quick start](ZABBIX-QUICK-START.md) | [Source policy and rotation](ZABBIX.md), [webhook media type](ZABBIX-WEBHOOK.md) |
| Hardware administrator | [Hardware state](HW-STATE.md) | [Power collection](POWER.md), [Inventory contract](INVENTORY.md) |
| API consumer | [HTTP reference](API-REFERENCE.md) | [Example login](API-REFERENCE.md#login-and-probes), [terminal configuration](TUI-GUIDE.md#install-and-connect) |
| Maintainer | [Architecture](ARCHITECTURE.md) | [Development](DEVELOPMENT.md), [theming](THEMING.md), [tests](../tests/README.md), [contributing](../CONTRIBUTING.md) |
| Upgrading operator | [Upgrade and rollback](INSTALLATION.md#upgrade-and-rollback) | [Staging checklist](STAGING-CHECKLIST.md), [Troubleshooting](TROUBLESHOOTING.md), [changelog](../CHANGELOG.md) |

All examples use synthetic identifiers. Replace hostnames, service origins, accounts and scope with your own staging values. External controllers, monitoring dashboards and Inventory services are yours to provide.
