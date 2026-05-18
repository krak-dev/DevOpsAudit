// Main entry point for DevOpsAudit prototype
// Include module files
include "architecture.jac";
include "agents.jac";
import:jac config;
import:jac integrations;

walker Main {
    can log;
    do {
        log("[MAIN] Initializing graph and starting audit workflow");
        
        if config.env == "prod" {
            integrations.fetch_aws_state();
        } else {
            // Initialize the graph from mock data
            spawn InitGraph();
        }
        
        // Trigger sentinel to detect drifts
        spawn TopologySentinel();
    }
}
