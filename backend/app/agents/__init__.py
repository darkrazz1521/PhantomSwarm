"""PhantomSwarm agent implementations (Squads 1, 2, 3, and 4)."""

from app.agents.archive_url_collector import ArchiveUrlCollectorAgent
from app.agents.asset_deduplicator import AssetDeduplicatorAgent
from app.agents.base import BaseAgent
from app.agents.change_detector import ChangeDetectorAgent
from app.agents.cve_feed_watcher import CveFeedWatcherAgent
from app.agents.false_positive_killer import FalsePositiveKillerAgent
from app.agents.http_metadata_reader import HttpMetadataReaderAgent
from app.agents.program_watcher import ProgramWatcherAgent
from app.agents.remediation_advisor import RemediationAdvisorAgent
from app.agents.report_formatter import ReportFormatterAgent
from app.agents.scope_parser import ScopeParserAgent
from app.agents.security_posture_auditor import SecurityPostureAuditorAgent
from app.agents.severity_estimator import SeverityEstimatorAgent
from app.agents.subdomain_collector import SubdomainCollectorAgent
from app.agents.tech_cve_matcher import TechCveMatcherAgent
from app.agents.tech_fingerprinter import TechFingerprinterAgent
from app.agents.telegram_dispatcher import TelegramDispatcherAgent

__all__ = [
    "BaseAgent",
    "ProgramWatcherAgent",
    "ScopeParserAgent",
    "SubdomainCollectorAgent",
    "AssetDeduplicatorAgent",
    "HttpMetadataReaderAgent",
    "TechFingerprinterAgent",
    "ArchiveUrlCollectorAgent",
    "ChangeDetectorAgent",
    "CveFeedWatcherAgent",
    "TechCveMatcherAgent",
    "SecurityPostureAuditorAgent",
    "FalsePositiveKillerAgent",
    "SeverityEstimatorAgent",
    "RemediationAdvisorAgent",
    "ReportFormatterAgent",
    "TelegramDispatcherAgent",
]
