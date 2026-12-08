import { useState } from 'react';

interface PairingCodeModalProps {
    code: string;
    title: string;
    hint: string;
    onClose: () => void;
}

export const PairingCodeModal = ({ code, title, hint, onClose }: PairingCodeModalProps) => {
    const [copyStatus, setCopyStatus] = useState('');

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(code);
            setCopyStatus('Код скопирован');
        } catch {
            setCopyStatus('Не удалось скопировать. Выделите код и скопируйте вручную.');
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
                        Сохраните код: он показывается только один раз.
                    </p>
                    
                    <div className="pairing_code_display">
                        {code}
                    </div>
                    
                    <p className="modal_hint">{hint}</p>
                    
                    <button className="btn btn_primary" onClick={handleCopy}>
                        Скопировать
                    </button>
                    
                    {copyStatus && <p role="status" className="modal_hint">{copyStatus}</p>}
                </div>
            </div>
        </div>
    );
};