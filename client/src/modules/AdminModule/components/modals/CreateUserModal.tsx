import { useState } from 'react';
import type { ChangeEvent, SubmitEvent } from 'react';
import { useAppDispatch, useAppSelector } from '~/hooks/redux';
import { createUser, fetchUsers } from '~/store/reducers/SettingsSlice';
import type { UserOut } from '~/models/api';
import type { Errors } from '~/models/Errors';
import { AdminService } from '~/services/AdminService';
import { parseError } from '~/utils/ParseError';

interface CreateUserModalProps {
    onClose: () => void;
    user?: UserOut;
}

export const CreateUserModal = ({ onClose, user }: CreateUserModalProps) => {
    const dispatch = useAppDispatch();
    const roles = useAppSelector(state => state.settingsReducer.roles);

    const [formData, setFormData] = useState({
        full_name: user?.full_name ?? '',
        login: user?.login ?? '',
        password: '',
        role_id: user?.role?.id.toString() ?? '',
    });
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        setFormData(prev => ({ ...prev, [name]: value }));
    };

    const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (saving) return;

        if (!formData.full_name.trim() || !formData.role_id || (!user && (!formData.login.trim() || !formData.password))) {
            setError('Заполните все обязательные поля');
            return;
        }

        if (formData.password && formData.password.length < 8) {
            setError('Пароль должен быть не короче 8 символов');
            return;
        }

        setSaving(true);
        setError(null);

        const fields = {
            full_name: formData.full_name.trim(),
            role_id: Number(formData.role_id),
        };

        try {
            if (user) {
                await AdminService.updateUser(user.id, {
                    ...fields,
                    password: formData.password || undefined,
                });
                void dispatch(fetchUsers());
            } else {
                await dispatch(createUser({
                    ...fields,
                    login: formData.login.trim(),
                    password: formData.password,
                })).unwrap();
            }
            onClose();
        } catch (err) {
            setError(user ? parseError(err).message : (err as Errors)?.message || 'Не удалось добавить сотрудника');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="add_user_modal_container" onClick={onClose}>
            <div className="add_user_modal" onClick={e => e.stopPropagation()}>
                <div className="add_user_modal_header">
                    <h2 className="add_user_modal_title">
                        {user ? 'Изменить сотрудника' : 'Добавить сотрудника'}
                    </h2>
                    <button className="icon_btn" onClick={onClose}>✖</button>
                </div>

                <form onSubmit={handleSubmit} className="modal_form">
                    <input
                        name="full_name"
                        className="modal_input"
                        placeholder="ФИО сотрудника *"
                        value={formData.full_name}
                        onChange={handleChange}
                        required
                    />

                    <input
                        name="login"
                        className="modal_input"
                        placeholder="Логин *"
                        value={formData.login}
                        onChange={handleChange}
                        required
                        readOnly={!!user}
                    />

                    <input
                        name="password"
                        className="modal_input"
                        type="password"
                        placeholder={user ? 'Новый пароль (необязательно)' : 'Пароль (от 8 символов) *'}
                        value={formData.password}
                        onChange={handleChange}
                        required={!user}
                        minLength={8}
                        maxLength={128}
                        autoComplete="new-password"
                    />

                    <label className="modal_field">
                        <span>Роль *</span>
                        <select
                            name="role_id"
                            className="modal_input"
                            value={formData.role_id}
                            onChange={handleChange}
                            required
                        >
                            <option value="">-- Выберите роль --</option>
                            {user?.role && !roles.some(role => role.id === user.role?.id) && (
                                <option value={user.role.id}>{user.role.name}</option>
                            )}
                            {roles.map(r => (
                                <option key={r.id} value={r.id}>{r.name}</option>
                            ))}
                        </select>
                    </label>

                    {error && <div className="modal_error">{error}</div>}

                    <button type="submit" className="btn btn_primary modal_submit" disabled={saving}>
                        {user ? 'Сохранить' : 'Создать сотрудника'}
                    </button>
                </form>
            </div>
        </div>
    );
};
