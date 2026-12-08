import { useState } from 'react';

interface TerminalTokenModalProps {
    token: string;
    onClose: () => void;
    title?: string;
}

export const TerminalTokenModal = ({ token, onClose, title = 'Токен терминала' }: TerminalTokenModalProps) => {
    const [copyStatus, setCopyStatus] = useState('');

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(token);
            setCopyStatus('Токен скопирован');
        } catch {
            setCopyStatus('Не удалось скопировать. Выделите токен и скопируйте вручную.');
        }
    };

    return (
        <div className="add_user_modal_container" onClick={onClose}>
            <div className="add_user_modal" onClick={e => e.stopPropagation()}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">{title}</h2>
                    <button className="icon_btn" onClick={onClose}>✖</button>
                </div>

                <div className="modal_content">
                    <p className="modal_warning">
                        ⚠️ Сохраните этот токен! Он показывается только один раз.
                    </p>
                    
                    <div className="token_display">
                        {token}
                    </div>
                    
                    <button className="btn btn_primary" onClick={handleCopy}>
                        Скопировать
                    </button>
                    
                    {copyStatus && <p role="status" className="modal_hint">{copyStatus}</p>}
                </div>
            </div>
        </div>
    );
};