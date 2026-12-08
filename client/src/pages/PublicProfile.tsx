import { useParams } from 'react-router';
import { Badge } from '~/modules/PublicModule/Badge';


export function PublicProfile() {
    const { token = '' } = useParams();
    return (
        <main className="public-profile">
            <title>Профиль участника</title>
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <meta name="robots" content="noindex,nofollow" />
            <meta name="referrer" content="no-referrer" />
            <section className="public-profile__card" aria-label="Профиль участника">
                {/^[A-Za-z0-9_-]{16,64}$/.test(token)
                    ? <Badge key={token} token={token} />
                    : <h1>Профиль не найден</h1>}
            </section>
        </main>
    );
}

