'use client'
// "Only my own foods" for the AI (#69): in the photo page, in "Describe your meal" and in Settings.
// One setting per person, so it stays the way it was left.
import { useApp } from './AppProvider'
import { Switch, errorText, toast } from './ui'
import { api } from '@/lib/client/api'
import type { User } from '@/lib/client/types'

export function OwnFoodsSwitch({ className = 'lrow', icon }: { className?: string; icon?: React.ReactNode }) {
  const { t, user, setUser } = useApp()
  const on = !!user.settings.aiOwnFoodsOnly
  async function set(v: boolean) {
    // it moves at once: the next photo already goes by what the switch shows
    setUser({ ...user, settings: { ...user.settings, aiOwnFoodsOnly: v } })
    try {
      const r = await api<{ user: User }>('/api/v1/me', { method: 'PATCH', body: { settings: { aiOwnFoodsOnly: v } } })
      setUser(r.user)
    } catch (e) {
      setUser({ ...user, settings: { ...user.settings, aiOwnFoodsOnly: !v } })
      toast(errorText(e, t), true)
    }
  }
  return (
    <div className={className}>
      {icon}
      <span className="lrow-m"><span className="lrow-t">{t('ai.ownOnly')}</span><span className="lrow-s">{t('ai.ownOnlyHint')}</span></span>
      <Switch checked={on} onChange={(v) => void set(v)} label={t('ai.ownOnly')} />
    </div>
  )
}
