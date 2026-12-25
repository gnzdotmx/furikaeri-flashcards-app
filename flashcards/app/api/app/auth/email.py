"""Optional SMTP for password-reset emails; logs reset link when SMTP unset."""

from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

from ..settings import Settings

logger = logging.getLogger(__name__)


def send_password_reset_email(settings: Settings, *, to_email: str, reset_url: str) -> None:
    """
    Send password-reset email via SMTP when configured.

    When SMTP_HOST is unset, log the reset URL so self-hosted operators can
    recover access without mail. Never logs the recipient password.
    """
    if not settings.smtp_host:
        logger.info(
            "Password reset (SMTP not configured). Reset link for %s: %s",
            to_email,
            reset_url,
        )
        return

    msg = EmailMessage()
    msg["Subject"] = "Reset your Furikaeri password"
    msg["From"] = settings.smtp_from or settings.smtp_user or "noreply@localhost"
    msg["To"] = to_email
    msg.set_content(
        "Use this link to reset your Furikaeri password. It expires in one hour.\n\n"
        f"{reset_url}\n\n"
        "If you did not request this, you can ignore this email.\n"
    )

    try:
        if settings.smtp_use_tls:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=30) as smtp:
                smtp.starttls()
                if settings.smtp_user:
                    smtp.login(settings.smtp_user, settings.smtp_password)
                smtp.send_message(msg)
        else:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=30) as smtp:
                if settings.smtp_user:
                    smtp.login(settings.smtp_user, settings.smtp_password)
                smtp.send_message(msg)
        logger.info("Password reset email sent to %s", to_email)
    except Exception:
        logger.exception("Failed to send password reset email to %s", to_email)
        raise
