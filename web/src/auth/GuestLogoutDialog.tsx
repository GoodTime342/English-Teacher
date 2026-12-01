import { useEffect, useState } from 'react'
import { authConfig, type AuthConfig, type SignIn } from './auth'
import EmailForm from './EmailForm'
import GoogleButton from './GoogleButton'
import Modal from '../ui/Modal'
import { useI18n } from '../i18n'

/** Shown when a guest (no account) logs out: the progress is kept only on this device's guest profile, so it would be lost. The guest can save
 *  it first by making an account with an email (a link to confirm it is sent) or with Google, or log out anyway. After the email is sent they may log
 *  out at once and sign in again later with that account. */
export default function GuestLogoutDialog({ onClose, onLogout, onSignedIn }: { onClose: () => void; onLogout: () => void; onSignedIn: (r: SignIn) => void }) {
  const { t } = useI18n()
  const [auth, setAuth] = useState<AuthConfig | null>(null)
  const [saved, setSaved] = useState<SignIn | null>(null) // the account made here: the progress is safe
  useEffect(() => { authConfig().then(setAuth) }, [])
  const googleId = auth?.google_client_id ?? null
  const canSave = !!auth && (auth.password_login || !!googleId)

  return (
    <Modal title={t(saved ? 'gl.savedTitle' : 'gl.title')} onClose={onClose} width={460}>
      <div data-guest-logout style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {saved ? (
          <>
            <div role="status" data-gl-saved style={{ fontSize: 14, lineHeight: 1.5 }}>
              {t(auth?.email_confirmation ? 'gl.sent' : 'gl.created', { email: saved.user.account?.email ?? '' })}
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-ghost" data-gl-stay onClick={() => onSignedIn(saved)}>{t('gl.stay')}</button>
              <button type="button" className="btn btn-primary" data-gl-logout onClick={onLogout}>{t('common.logout')}</button>
            </div>
          </>
        ) : (
          <>
            <div role="alert" data-gl-warning style={{ fontSize: 14, lineHeight: 1.5, padding: '10px 12px', borderRadius: 12, background: 'color-mix(in srgb, var(--color-danger) 12%, transparent)' }}>
              <i className="ph ph-warning" style={{ color: 'var(--color-danger)', marginRight: 8 }} />{t('gl.warn')}
            </div>
            {canSave && (
              <div data-gl-save style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{t('gl.keepTitle')}</div>
                <div className="card-meta">{t(auth?.email_confirmation ? 'gl.keepSub' : 'gl.keepSubNoMail')}</div>
                {googleId && (
                  <div>
                    <GoogleButton clientId={googleId} claimGuest onSignedIn={onSignedIn} />
                    {auth?.password_login && <div className="divider" style={{ marginTop: 12 }}><span>{t('login.orEmail')}</span></div>}
                  </div>
                )}
                {auth?.password_login && <EmailForm mode="signup" claimGuest onDone={setSaved} />}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-ghost" data-gl-cancel onClick={onClose}>{t('gl.cancel')}</button>
              <button type="button" className="btn btn-secondary" data-gl-anyway onClick={onLogout} style={{ color: 'var(--color-danger)' }}>{t('gl.anyway')}</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
