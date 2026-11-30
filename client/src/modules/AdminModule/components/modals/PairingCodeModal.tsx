import {useState} from 'react';

interface Props {
    code: string;
    title: string;
    hint: string;
    onClose: () => void;
}

/** Одноразовый код подключения: показывается один раз, копируется в буфер. */
export const PairingCodeModal = ({code, title, hint, onClose}: Props) => {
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
            <div className="add_user_modal" onClick={e => e.stopPropagation()} style={{maxWidth: '500px'}}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">{title}</h2>
                    <button className="icon_btn" onClick={onClose}>✖</button>
                </div>

                <div style={{padding: '24px'}}>
                    <p style={{color: 'var(--danger)', marginBottom: '16px', fontWeight: 'bold'}}>
                        Сохраните код: он показывается только один раз.
                    </p>
                    <div style={{
                        background: 'var(--tpu-gray-bg)',
                        padding: '24px',
                        borderRadius: '6px',
                        fontFamily: 'monospace',
                        fontSize: '28px',
                        letterSpacing: '4px',
                        textAlign: 'center',
                        wordBreak: 'break-all',
                        marginBottom: '16px'
                    }}>
                        {code}
                    </div>
                    <p style={{color: 'var(--tpu-gray-text)', fontSize: '14px', marginBottom: '16px'}}>{hint}</p>
                    <button className="btn btn_primary" onClick={handleCopy}>Скопировать</button>
                    {copyStatus && <p role="status">{copyStatus}</p>}
                </div>
            </div>
        </div>
    );
};
