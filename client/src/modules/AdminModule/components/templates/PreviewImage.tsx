import { useState } from "react";


export function PreviewImage({ url }: { url: string }) {
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    if (failed) {
        return (
            <div className="template_actions">
                <p role="alert">Не удалось загрузить изображение. Проверьте ID участника и подключение.</p>
                <button 
                    className="icon_btn" 
                    type="button" 
                    onClick={() => {
                        setFailed(false);
                        setAttempt(value => value + 1);
                    }}
                >
                    Повторить загрузку PNG
                </button>
            </div>
        );
    }

    return (
        <img 
            key={attempt} 
            className="template_preview" 
            src={url} 
            alt="Предпросмотр наклейки"
            onError={() => setFailed(true)}
        />
    );
}