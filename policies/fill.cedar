// SIGHTFORM safety rules. Nothing is printed on the form unless these allow it.
// Cedar denies by default, so the app itself (Agent::"sightform") can never
// fill or tick anything: only the person can, after confirming.

@id("owner_fill_confirmed")
permit (principal == User::"owner", action == Action::"fill", resource)
when { context.userConfirmed };

@id("owner_tick_confirmed")
permit (principal == User::"owner", action == Action::"tick", resource)
when { context.userConfirmed };

@id("deny_low_confidence")
forbid (principal, action, resource)
when { resource.ocrConfidence < 85 };

@id("deny_signature")
forbid (principal, action, resource)
when { resource.kind == "signature" };

@id("deny_audit_failed")
forbid (principal, action == Action::"tick", resource)
unless { resource.auditOk };

@id("deny_trap_unwarned")
forbid (principal, action == Action::"tick", resource)
when { resource.trapFlag && !context.warningHeard };
