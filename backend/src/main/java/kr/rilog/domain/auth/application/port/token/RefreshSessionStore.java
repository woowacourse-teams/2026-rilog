package kr.rilog.domain.auth.application.port.token;

import kr.rilog.domain.auth.entity.RefreshSession;

import java.util.Optional;

public interface RefreshSessionStore {

    void save(RefreshSession refreshSession);

    /** 세션을 조회하면서 폐기해 같은 토큰을 동시에 소비할 수 없게 한다. */
    Optional<RefreshSession> consume(String tokenHash);

    /** 이미 폐기되었거나 저장된 적 없는 토큰에도 호출할 수 있다. */
    void revoke(String tokenHash);

}
