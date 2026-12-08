import { useEffect, useState } from "react";
import type { ProfileActive, ProfileRevoked } from "~/models/api";
import { PublicService } from "~/services/PublicService";
import { parseError } from "~/utils/ParseError";

type Profile = ProfileActive | ProfileRevoked;
type View = Profile | { status: 'loading' | 'missing' | 'error' | 'limited' };

export function Badge({ token }: { token: string }) {
    const [view, setView] = useState<View>({ status: 'loading' });
    const [attempt, setAttempt] = useState(0);
    const [photoFailed, setPhotoFailed] = useState(false);
    
    const endpoint = `/api/public/profile/${token}`;

    useEffect(() => {
        let active = true;
        
        const load = async () => {
            try {
                const res = await PublicService.getProfile(token);
                const profile = res.data
                if (!active) return;
                
                if (profile?.status === 'active' || profile?.status === 'revoked') {
                    setView(profile);
                } else {
                    setView({ status: 'error' });
                }
            } catch (e) {
                if (!active) return;
                
                const error = parseError(e);
                
                if (error.statusCode === 404) {
                    setView({ status: 'missing' });
                } else if (error.statusCode === 429) {
                    setView({ status: 'limited' });
                } else {
                    setView({ status: 'error' });
                }
            }
        };

        void load();
        return () => { active = false; };
    }, [token, attempt]);

    switch (view.status) {
        case 'loading':
            return <p role="status">Загрузка профиля…</p>;
            
        case 'missing':
            return <h1>Профиль не найден</h1>;
            
        case 'revoked':
            return <h1>Бейдж аннулирован</h1>;
            
        case 'error':
        case 'limited':
            return (
                <>
                    <h1>{view.status === 'limited' ? 'Слишком много запросов' : 'Не удалось загрузить профиль'}</h1>
                    {view.status === 'limited' && <p>Повторите попытку позже.</p>}
                    <button 
                        className="btn btn_secondary" 
                        onClick={() => {
                            setView({ status: 'loading' });
                            setAttempt(value => value + 1);
                        }}
                    >
                        Попробовать снова
                    </button>
                </>
            );
            
        case 'active':
            return (
                <>
                    <p className="public-profile__status">Действует</p>
                    {view.photo_url === `${endpoint}/photo` && !photoFailed ? (
                        <img 
                            className="public-profile__photo" 
                            src={view.photo_url}
                            alt="Фото участника" 
                            referrerPolicy="no-referrer" 
                            onError={() => setPhotoFailed(true)}
                        />
                    ) : (
                        <p className="public-profile__placeholder">Фото не загружено</p>
                    )}
                    <h1>{view.full_name}</h1>
                    <dl>
                        <dt>Должность</dt><dd>{view.position || 'Не указана'}</dd>
                        <dt>Организация</dt><dd>{view.organization || 'Не указана'}</dd>
                    </dl>
                </>
            );
    }
}