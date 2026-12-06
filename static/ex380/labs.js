// Original exam-style practice scenarios; not actual exam tasks.
export const labs = [
  {
    "id": "ldap",
    "title": "Authenticate with LDAP and sync groups",
    "objective": "AUTHENTICATION & IDENTITIES",
    "brief": "Configure LDAPS login against idm.example.com:636. Sync only ocp-admins and ocp-devs into OpenShift every 30 minutes using a CronJob in ldap-sync. Preserve existing identity providers.",
    "fixtures": [
      "RFC2307 directory with posixGroup group objects under ou=groups,dc=example,dc=com and users under cn=users,dc=example,dc=com. Groups supply memberUid; users supply uid.",
      "A trusted LDAP CA file (ldap-ca.crt), a file containing the lab bind password (bind-password, no trailing newline), and a test LDAP user's credentials.",
      "Cluster admin access and a Red Hat registry pull secret for the OpenShift CLI image."
    ],
    "checks": [
      [
        "login",
        "A test LDAP user signs in through the new provider; existing providers remain available."
      ],
      [
        "groups",
        "Only the requested LDAP groups are imported by this sync; membership matches the directory."
      ],
      [
        "schedule",
        "A manually triggered Job succeeds using the CronJob service account and the schedule is */30 * * * *."
      ]
    ],
    "hint": "OAuth and oc adm groups sync read separate configurations. Test the sync without --confirm first. An RFC2307 whitelist can use the full group DNs.",
    "steps": [
      {
        "title": "Create namespaced trust and credential resources",
        "note": "Keep the files supplied by the lab out of Git and command history. The OAuth bind secret key must be bindPassword; the OAuth CA ConfigMap key must be ca.crt.",
        "code": "oc create namespace ldap-sync\nfor ns in openshift-config ldap-sync; do\n  oc -n \"$ns\" create secret generic ldap-bind --from-file=bindPassword=bind-password\n  oc -n \"$ns\" create configmap ldap-ca --from-file=ca.crt=ldap-ca.crt\ndone\noc edit oauth cluster"
      },
      {
        "title": "Append this item under spec.identityProviders",
        "note": "Do not replace other entries. Test the new provider with a separate browser session and check the authentication ClusterOperator. Keep the original administrator session open.",
        "code": "- name: lab-ldap\n  type: LDAP\n  mappingMethod: claim\n  ldap:\n    url: \"ldaps://idm.example.com:636/cn=users,dc=example,dc=com?uid?sub?(objectClass=person)\"\n    bindDN: uid=ocp-bind,cn=users,dc=example,dc=com\n    bindPassword:\n      name: ldap-bind\n    ca:\n      name: ldap-ca\n    insecure: false\n    attributes:\n      id: [dn]\n      preferredUsername: [uid]\n      name: [cn]\n      email: [mail]"
      },
      {
        "title": "Save the group configuration as ldap-sync.yaml",
        "note": "The group identifiers below are DNs; memberUid values are resolved against the users' uid attribute. Do not add skip-on-error settings to mask directory errors.",
        "code": "apiVersion: v1\nkind: LDAPSyncConfig\nurl: ldaps://idm.example.com:636\ninsecure: false\nbindDN: uid=ocp-bind,cn=users,dc=example,dc=com\nbindPassword:\n  file: /etc/ldap-secret/bindPassword\nca: /etc/ldap-ca/ca.crt\nrfc2307:\n  groupsQuery:\n    baseDN: ou=groups,dc=example,dc=com\n    scope: sub\n    derefAliases: never\n    pageSize: 0\n  groupUIDAttribute: dn\n  groupNameAttributes: [cn]\n  groupMembershipAttributes: [memberUid]\n  usersQuery:\n    baseDN: cn=users,dc=example,dc=com\n    scope: sub\n    derefAliases: never\n    filter: \"(objectClass=person)\"\n    pageSize: 0\n  userUIDAttribute: uid\n  userNameAttributes: [uid]"
      },
      {
        "title": "Create the whitelist and restricted identity",
        "note": "OpenShift Group objects are cluster-scoped. This role can reconcile groups, not administer the cluster. LDAP selection lives in the sync config and whitelist, not RBAC.",
        "code": "printf '%s\\n' \\\n  'cn=ocp-admins,ou=groups,dc=example,dc=com' \\\n  'cn=ocp-devs,ou=groups,dc=example,dc=com' > whitelist.txt\noc -n ldap-sync create configmap ldap-sync-config \\\n  --from-file=ldap-sync.yaml --from-file=whitelist.txt\noc -n ldap-sync create serviceaccount ldap-group-syncer\noc create clusterrole ldap-group-syncer \\\n  --verb=get,list,create,update --resource=groups.user.openshift.io\noc create clusterrolebinding ldap-group-syncer \\\n  --clusterrole=ldap-group-syncer \\\n  --serviceaccount=ldap-sync:ldap-group-syncer"
      },
      {
        "title": "Save as cronjob.yaml and apply",
        "note": "Use the CLI image matching your cluster release; v4.22 is the example. The schedule starts suspended so you can preview the sync before enabling writes.",
        "code": "apiVersion: batch/v1\nkind: CronJob\nmetadata:\n  name: ldap-group-sync\n  namespace: ldap-sync\nspec:\n  schedule: \"*/30 * * * *\"\n  suspend: true\n  concurrencyPolicy: Forbid\n  jobTemplate:\n    spec:\n      template:\n        spec:\n          serviceAccountName: ldap-group-syncer\n          restartPolicy: Never\n          containers:\n            - name: sync\n              image: registry.redhat.io/openshift4/ose-cli-rhel9:v4.22\n              command: [oc, adm, groups, sync]\n              args: [\"--sync-config=/etc/config/ldap-sync.yaml\", \"--whitelist=/etc/config/whitelist.txt\", \"--confirm\"]\n              volumeMounts:\n                - {name: config, mountPath: /etc/config, readOnly: true}\n                - {name: secret, mountPath: /etc/ldap-secret, readOnly: true}\n                - {name: ca, mountPath: /etc/ldap-ca, readOnly: true}\n          volumes:\n            - name: config\n              configMap: {name: ldap-sync-config}\n            - name: secret\n              secret: {secretName: ldap-bind}\n            - name: ca\n              configMap: {name: ldap-ca}"
      },
      {
        "title": "Prove both OAuth and group reconciliation",
        "note": "Review the preview logs first. If the preview identifies only the two intended groups and their members, run the confirmed Job, verify the groups, and enable the schedule. Use fresh manual Job names on subsequent attempts.",
        "code": "oc get co authentication\noc apply -f cronjob.yaml\noc -n ldap-sync create job ldap-sync-preview --from=cronjob/ldap-group-sync \\\n  --dry-run=client -o json | \\\n  python3 -c 'import json,sys; j=json.load(sys.stdin); j[\"spec\"][\"template\"][\"spec\"][\"containers\"][0][\"args\"].remove(\"--confirm\"); print(json.dumps(j))' | oc apply -f -\noc -n ldap-sync wait --for=condition=complete job/ldap-sync-preview --timeout=120s\noc -n ldap-sync logs job/ldap-sync-preview\n\n# Continue only after reviewing the preview.\noc -n ldap-sync create job ldap-sync-verify --from=cronjob/ldap-group-sync\noc -n ldap-sync wait --for=condition=complete job/ldap-sync-verify --timeout=120s\noc -n ldap-sync logs job/ldap-sync-verify\noc get group ocp-admins ocp-devs -o yaml\noc -n ldap-sync patch cronjob ldap-group-sync --type=merge -p '{\"spec\":{\"suspend\":false}}'"
      }
    ]
  },
  {
    "id": "gitops",
    "title": "Reconcile payments with OpenShift GitOps",
    "objective": "GITOPS",
    "brief": "Install the Red Hat OpenShift GitOps Operator. Configure payment-gateway in openshift-gitops to deploy the main branch's overlays/prod from https://git.example.com/platform/apps.git into payments-prod. Turn on pruning, self-healing, and destination namespace creation.",
    "fixtures": [
      "The Red Hat Operators catalog is enabled. The example Git server is reachable and contains a valid Kustomize overlay with a Deployment and Service.",
      "The Argo CD repository credentials and CA are available if needed. A lab admin can configure the target-scoped controller permissions, including permission to create the target Namespace."
    ],
    "checks": [
      [
        "sync",
        "payment-gateway is Synced and Healthy, with the workloads in payments-prod."
      ],
      [
        "namespace",
        "A fresh run creates payments-prod without a candidate manually creating it."
      ],
      [
        "drift",
        "A manual replica edit self-heals; removing a disposable tracked resource in Git prunes it."
      ]
    ],
    "hint": "CreateNamespace is a sync option, not an RBAC grant. A healthy YAML spec does not prove the target actually synced.",
    "steps": [
      {
        "title": "Install the operator and check the default Argo CD",
        "note": "In Administrator → Operators → OperatorHub, choose Red Hat OpenShift GitOps and install with the provided channel and an automatic approval in the default installation namespace. Wait for the Subscription's installed CSV to succeed and the Argo CD instance to become ready. Ensure its project allows the source and destination; have the lab administrator provide narrowly scoped permissions for the rendered resources and namespace bootstrap. Do not blanket-bind cluster-admin.",
        "code": "oc get packagemanifest openshift-gitops-operator -n openshift-marketplace\noc get subscriptions,csv -A | grep openshift-gitops\noc -n openshift-gitops get argocd,pods\noc -n openshift-gitops get appproject default -o yaml"
      },
      {
        "title": "Save and apply payment-gateway.yaml",
        "note": "The Git URL and content are supplied lab fixtures, not public endpoints. Do not put repository credentials in the manifest.",
        "code": "apiVersion: argoproj.io/v1alpha1\nkind: Application\nmetadata:\n  name: payment-gateway\n  namespace: openshift-gitops\nspec:\n  project: default\n  source:\n    repoURL: https://git.example.com/platform/apps.git\n    targetRevision: main\n    path: overlays/prod\n  destination:\n    server: https://kubernetes.default.svc\n    namespace: payments-prod\n  syncPolicy:\n    automated:\n      prune: true\n      selfHeal: true\n    syncOptions:\n      - CreateNamespace=true"
      },
      {
        "title": "Check reconciliation and challenge it",
        "note": "Inspect Application conditions if the controller cannot create the destination or manage a resource. Test drift using an overlay-managed field with no autoscaler; check pruning by removing only a disposable manifest from Git while leaving other resources in the application.",
        "code": "oc apply -f payment-gateway.yaml\noc -n openshift-gitops get application payment-gateway -w\noc get namespace payments-prod\noc -n payments-prod get deployments,services\noc -n openshift-gitops describe application payment-gateway"
      }
    ]
  },
  {
    "id": "partition",
    "title": "Partition infra nodes and roll out a sysctl",
    "objective": "CLUSTER PARTITIONING & POD SCHEDULING",
    "brief": "Dedicate worker-2 and worker-3 to logging. Keep ordinary applications off them and ensure the logging workload deliberately targets them. Set vm.max_map_count=262144 on the worker MachineConfig pool, not the control plane.",
    "fixtures": [
      "A disposable multi-node cluster with spare capacity and healthy MachineConfigPools. These infra candidates retain their worker role and stay in the worker pool; no custom infra pool is needed for this scenario.",
      "An operator or controller owner for any existing logging workload. Use a replaceable test workload to prove placement before moving logging."
    ],
    "checks": [
      [
        "place",
        "The logging workload selects and tolerates both infra nodes; a normal workload is not scheduled there."
      ],
      [
        "drain",
        "Pre-existing ordinary applications are moved off the two nodes; no unmanaged eviction or blanket disruption."
      ],
      [
        "pool",
        "Worker MCP is Updated and not Updating or Degraded; the live sysctl matches on a worker and the configuration does not target the control plane."
      ]
    ],
    "hint": "A toleration permits placement but does not select a node. NoSchedule does not evict existing pods. The MachineConfig rollout may drain and reboot workers.",
    "steps": [
      {
        "title": "Inspect, label and taint both nodes",
        "note": "Check the current pods, capacity and disruption budgets first. Move existing non-infra workloads through a controlled eviction or rollout, respecting PDBs and checking replicas. Do not force eviction to pass the lab.",
        "code": "oc get nodes\noc get mcp\noc get pods -A --field-selector spec.nodeName=worker-2\noc get pods -A --field-selector spec.nodeName=worker-3\noc label node worker-2 worker-3 node-role.kubernetes.io/infra=\noc adm taint nodes worker-2 worker-3 node-role.kubernetes.io/infra=:NoSchedule"
      },
      {
        "title": "Set the logging workload's scheduling configuration",
        "note": "For a Deployment this goes under spec.template.spec. For operator-managed logging use the operator's supported placement fields, not a direct patch the operator will undo.",
        "code": "nodeSelector:\n  node-role.kubernetes.io/infra: \"\"\ntolerations:\n  - key: node-role.kubernetes.io/infra\n    operator: Exists\n    effect: NoSchedule"
      },
      {
        "title": "Apply worker-sysctl.yaml during the lab change window",
        "note": "The data URL contains the value plus a newline. Review pool health before starting. Do not use this on a shared or production cluster.",
        "code": "apiVersion: machineconfiguration.openshift.io/v1\nkind: MachineConfig\nmetadata:\n  name: 99-worker-sysctl-max-map\n  labels:\n    machineconfiguration.openshift.io/role: worker\nspec:\n  config:\n    ignition:\n      version: 3.4.0\n    storage:\n      files:\n        - path: /etc/sysctl.d/99-elasticsearch.conf\n          mode: 420\n          overwrite: true\n          contents:\n            source: data:text/plain;charset=utf-8;base64,dm0ubWF4X21hcF9jb3VudD0yNjIxNDQK"
      },
      {
        "title": "Verify effective state",
        "note": "Wait for the new desired config to be rendered before treating an Updated status as proof. Compare desired/current assignments and check the live sysctl and workload node placement.",
        "code": "oc apply -f worker-sysctl.yaml\noc get mcp -w\noc describe mcp worker\noc debug node/worker-2 -- chroot /host sysctl -n vm.max_map_count\noc get pods -A -o wide"
      }
    ]
  },
  {
    "id": "oadp",
    "title": "Back up and restore billing data",
    "objective": "OPENSHIFT API FOR DATA PROTECTION",
    "brief": "Schedule a daily 02:00 UTC backup of billing with a seven-day retention, including its persistent data. Take an immediate backup called billing-pre-upgrade. Restore it into billing-restore and prove that a known file survived.",
    "fixtures": [
      "OADP, a healthy DataProtectionApplication and a BackupStorageLocation named velero-backups in openshift-adp.",
      "The node agent and supported filesystem backup uploader are enabled. A running billing pod mounts the PVC and holds a known test file. The lab scheduler uses UTC. The restore namespace is not in use."
    ],
    "checks": [
      [
        "schedule",
        "daily-billing-backup runs at 02:00 UTC and its template scopes the backup to billing with a seven-day TTL."
      ],
      [
        "backup",
        "billing-pre-upgrade reaches Completed and PodVolumeBackup confirms the billing PVC data was captured."
      ],
      [
        "restore",
        "The restore completes, the restored PVC is bound, and the known file reads correctly from the restored workload."
      ]
    ],
    "hint": "An exported workload manifest and a completed Backup object are not proof of volume recovery. Check volume-level results and read the file in the restored pod.",
    "steps": [
      {
        "title": "Confirm storage and apply billing-backups.yaml",
        "note": "This variant uses filesystem backup, not CSI snapshots. Temporarily stop writes if the application requires consistency; do not use a busy database as the lab fixture.",
        "code": "oc -n openshift-adp get dpa,backupstoragelocation\noc -n openshift-adp get pods\noc -n billing get pods,pvc"
      },
      {
        "title": "Define the schedule and on-demand Backup",
        "note": "Use the provided storage location explicitly and keep the templates aligned.",
        "code": "apiVersion: velero.io/v1\nkind: Schedule\nmetadata:\n  name: daily-billing-backup\n  namespace: openshift-adp\nspec:\n  schedule: \"0 2 * * *\"\n  template:\n    includedNamespaces: [billing]\n    storageLocation: velero-backups\n    defaultVolumesToFsBackup: true\n    snapshotVolumes: false\n    ttl: 168h0m0s\n---\napiVersion: velero.io/v1\nkind: Backup\nmetadata:\n  name: billing-pre-upgrade\n  namespace: openshift-adp\nspec:\n  includedNamespaces: [billing]\n  storageLocation: velero-backups\n  defaultVolumesToFsBackup: true\n  snapshotVolumes: false\n  ttl: 168h0m0s"
      },
      {
        "title": "Apply the backup and inspect volume evidence before restoring",
        "note": "Use a fresh backup name if the one-time object already exists. Check errors/warnings and verify the volume backup belongs to the expected workload.",
        "code": "oc apply -f billing-backups.yaml\noc -n openshift-adp get schedule daily-billing-backup -o yaml\noc -n openshift-adp get backup billing-pre-upgrade -w\noc -n openshift-adp describe backup billing-pre-upgrade\noc -n openshift-adp get podvolumebackups -l velero.io/backup-name=billing-pre-upgrade -o yaml"
      },
      {
        "title": "Restore into a separate namespace and validate",
        "note": "Save this as billing-restore.yaml, apply it, then check the Restore and PodVolumeRestore phases, restored PVC, and the known file via oc -n billing-restore exec deploy/<billing-deployment> -- cat <test-file-path>. Do not overwrite the source workload.",
        "code": "apiVersion: velero.io/v1\nkind: Restore\nmetadata:\n  name: billing-restore-check\n  namespace: openshift-adp\nspec:\n  backupName: billing-pre-upgrade\n  includedNamespaces: [billing]\n  namespaceMapping:\n    billing: billing-restore"
      }
    ]
  },
  {
    "id": "monitoring",
    "title": "Scrape an app and prove a 500 alert fires",
    "objective": "CLUSTER MONITORING & METRICS",
    "brief": "Enable user workload monitoring without replacing other monitoring configuration. Scrape the inventory-api Service metrics port at /q/metrics every 15 seconds. Create inventory-high-errors so HighErrorRate fires at critical severity when the increase in HTTP 500s exceeds five in five minutes for at least one minute.",
    "fixtures": [
      "inventory contains a matching Service labeled app=inventory-api; its metrics port is named metrics and targets ready pods.",
      "The test app exposes http_requests_total with a status label and a fixture endpoint for generating HTTP 500s. You can query the cluster monitoring UI."
    ],
    "checks": [
      [
        "target",
        "The target is Up in Observe → Targets and has the specified scrape path and interval."
      ],
      [
        "threshold",
        "Controlled traffic triggers the Critical alert only when over the stated threshold and for-duration."
      ],
      [
        "scope",
        "Existing monitoring settings are preserved and errors from unrelated workloads do not trigger the rule."
      ]
    ],
    "hint": "ServiceMonitor matches Service labels and names a Service port, not a container port number. Give the scraped series a predictable job label.",
    "steps": [
      {
        "title": "Enable user workload monitoring",
        "note": "If cluster-monitoring-config exists, edit it and add enableUserWorkload: true inside the existing config.yaml without replacing other keys. If absent, apply the minimal ConfigMap shown.",
        "code": "apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: cluster-monitoring-config\n  namespace: openshift-monitoring\ndata:\n  config.yaml: |\n    enableUserWorkload: true"
      },
      {
        "title": "Save and apply inventory-monitoring.yaml",
        "note": "jobLabel reads the app label from the selected Service. Sum increases across replicas so the alert captures the service total, rather than requiring a single replica to exceed the threshold.",
        "code": "apiVersion: monitoring.coreos.com/v1\nkind: ServiceMonitor\nmetadata:\n  name: inventory-api-monitor\n  namespace: inventory\nspec:\n  jobLabel: app\n  selector:\n    matchLabels:\n      app: inventory-api\n  endpoints:\n    - port: metrics\n      path: /q/metrics\n      interval: 15s\n---\napiVersion: monitoring.coreos.com/v1\nkind: PrometheusRule\nmetadata:\n  name: inventory-high-errors\n  namespace: inventory\nspec:\n  groups:\n    - name: inventory.rules\n      rules:\n        - alert: HighErrorRate\n          expr: sum(increase(http_requests_total{namespace=\"inventory\",job=\"inventory-api\",status=\"500\"}[5m])) > 5\n          for: 1m\n          labels:\n            severity: critical\n          annotations:\n            summary: \"More than five HTTP 500s in five minutes on inventory-api\""
      },
      {
        "title": "Verify discovery and trigger a known sample",
        "note": "Check that the counter has been scraped at baseline, drive enough synthetic 500s for a full minute above threshold, and inspect Pending then Firing in Observe → Alerting. Stop test traffic and verify the alert clears.",
        "code": "oc -n openshift-user-workload-monitoring get pods\noc -n inventory get svc inventory-api --show-labels\noc apply -f inventory-monitoring.yaml\noc -n inventory get servicemonitor inventory-api-monitor\noc -n inventory get prometheusrule inventory-high-errors"
      }
    ]
  },
  {
    "id": "logging",
    "title": "Forward only finance application logs",
    "objective": "CLUSTER LOGGING",
    "brief": "Forward application logs from finance, and no other namespace, to tcp://syslog.example.com:514 using RFC5424. Preserve any unrelated collectors or pipelines. Verify both an included and an excluded log marker with the lab receiver.",
    "fixtures": [
      "A disposable cluster with Red Hat OpenShift Logging 6.4 and the observability.openshift.io/v1 API. Do not apply this manifest to the legacy Logging 5.x API.",
      "A TCP syslog receiver accepting RFC5424 at syslog.example.com:514 on the lab network, and application loggers in finance and another test namespace."
    ],
    "checks": [
      [
        "pipeline",
        "The forwarder is accepted and ready using a service account authorised for application collection only."
      ],
      [
        "positive",
        "The receiver gets the unique finance marker in RFC5424 format."
      ],
      [
        "negative",
        "A different marker from the other test namespace and any infrastructure/audit data are not forwarded by this pipeline."
      ]
    ],
    "hint": "On Logging 6.x the collection service account is explicit. Use a named application input with a namespace allowlist rather than the built-in all-application input.",
    "steps": [
      {
        "title": "Confirm the API and grant only application log collection",
        "note": "Use a dedicated service account for the lab forwarder. The collector role and the namespace allowlist serve different purposes.",
        "code": "oc api-resources --api-group=observability.openshift.io\noc -n openshift-logging create serviceaccount finance-logcollector\noc adm policy add-cluster-role-to-user collect-application-logs \\\n  system:serviceaccount:openshift-logging:finance-logcollector"
      },
      {
        "title": "Save and apply finance-forwarder.yaml",
        "note": "TCP without TLS is only for the specified lab receiver. Use the installed CRD's oc explain output before adapting to another Logging version.",
        "code": "apiVersion: observability.openshift.io/v1\nkind: ClusterLogForwarder\nmetadata:\n  name: finance-forwarder\n  namespace: openshift-logging\nspec:\n  serviceAccount:\n    name: finance-logcollector\n  inputs:\n    - name: finance-app-logs\n      type: application\n      application:\n        includes:\n          - namespace: finance\n  outputs:\n    - name: external-syslog\n      type: syslog\n      syslog:\n        url: tcp://syslog.example.com:514\n        rfc: RFC5424\n  pipelines:\n    - name: finance-to-syslog\n      inputRefs: [finance-app-logs]\n      outputRefs: [external-syslog]"
      },
      {
        "title": "Check the status and validate at the receiver",
        "note": "Use distinct, non-sensitive markers printed to stdout by the test applications. Check receiver time window and collector readiness so the negative assertion is meaningful.",
        "code": "oc apply --dry-run=server -f finance-forwarder.yaml\noc apply -f finance-forwarder.yaml\noc -n openshift-logging get clusterlogforwarder finance-forwarder -o yaml\noc -n openshift-logging get pods"
      }
    ]
  }
];
